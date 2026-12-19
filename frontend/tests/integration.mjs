// Starts isolated real servers and exercises the API client through Vite's proxy.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, unlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import ts from 'typescript';

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(frontend, '..');
const database = join(tmpdir(), `maru-integration-${crypto.randomUUID()}.sqlite3`);
async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
const backendPort = await freePort();
const frontendPort = await freePort();
const origin = `http://127.0.0.1:${frontendPort}`;
const children = [];
let logs = '';
function start(command, args, cwd, extraEnv) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...extraEnv }, windowsHide: true });
  children.push(child);
  child.stdout.on('data', data => { logs += data; });
  child.stderr.on('data', data => { logs += data; });
  child.on('error', error => { logs += error.message; });
}
async function waitFor(predicate) {
  for (let i = 0; i < 100; i++) {
    try { if (await predicate()) return; } catch { /* server starting */ }
    await delay(100);
  }
  throw new Error(`Integration timed out\n${logs}`);
}

try {
  start(process.env.PYTHON || join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'),
    ['-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', String(backendPort)], root,
    { MARU_DB_PATH: database });
  start(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(frontendPort), '--strictPort'],
    frontend, { MARU_API_PROXY_TARGET: `http://127.0.0.1:${backendPort}` });
  await waitFor(async () => (await fetch(`${origin}/api/health`)).ok);
  assert.match(await (await fetch(origin)).text(), /<div id="root">/);

  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  const source = (await readFile(join(frontend, 'src/api.ts'), 'utf8'))
    .replace('import.meta.env.VITE_API_BASE_URL', JSON.stringify(origin));
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const loadClient = () => import(`data:text/javascript;base64,${Buffer.from(js + `\n// ${crypto.randomUUID()}`).toString('base64')}`);
  const api = await loadClient();
  await api.initializeApi();
  const state = { currentShowId: 'test', shows: [{ id: 'test', title: 'Integration', layout: 'A', layouts: { A: [] } }] };
  api.persistState(state);
  await waitFor(() => !storage.has('maru-pending-save'));
  const url = `${origin}/api/workspaces/${storage.get('maru-workspace-id')}`;
  assert.deepEqual((await (await fetch(url)).json()).state, state);
  const reloaded = await loadClient();
  await reloaded.initializeApi();
  assert.deepEqual(reloaded.readInitialState(), state);
  assert.equal((await fetch(url, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state, revision: 0 }),
  })).status, 409);
  console.log('PASS: Vite proxy -> FastAPI -> SQLite; API client save, reload and conflict protection');
} finally {
  for (const child of children) child.kill();
  await Promise.all(children.map(child => child.exitCode === null
    ? new Promise(resolve => child.once('exit', resolve)) : Promise.resolve()));
  await unlink(database).catch(error => { if (error.code !== 'ENOENT') throw error; });
}
