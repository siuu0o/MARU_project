import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/api.ts', import.meta.url), 'utf8');
const snapshot = { currentShowId: 'ex1', shows: [{ id: 'ex1', title: '전시', layout: 'A', layouts: { A: [] } }] };
async function client(entries, fetcher) {
  const storage = new Map(Object.entries(entries));
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  globalThis.fetch = fetcher;
  const js = ts.transpileModule(source.replace('import.meta.env.VITE_API_BASE_URL', "''"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const api = await import(`data:text/javascript;base64,${Buffer.from(js + `\n// ${crypto.randomUUID()}`).toString('base64')}`);
  return { api, storage };
}
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });

test('existing local data migrates and rapid edits save the latest snapshot', async () => {
  const writes = [];
  const { api, storage } = await client({ 'maru-demo-v2': JSON.stringify(snapshot) }, async (url, options) => {
    assert.match(url, /^\/api\/workspaces\/[0-9a-f-]+$/);
    if (options.method === 'GET') return reply({ state: null, revision: 0 });
    writes.push(JSON.parse(options.body));
    return reply({ revision: writes.length });
  });
  await api.initializeApi();
  assert.deepEqual(api.readInitialState(), snapshot);
  api.persistState(snapshot);
  api.persistState({ ...snapshot, visitorCount: 123 });
  await delay(450);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].state.visitorCount, 123);
  assert.equal(writes[0].revision, 0);
  assert.equal(storage.has('maru-pending-save'), false);
  assert.equal(api.getConnectionStatus().error, false);
});

test('server state replaces the older browser cache', async () => {
  const { api } = await client({ 'maru-demo-v2': JSON.stringify(snapshot) }, async () =>
    reply({ state: { ...snapshot, visitorCount: 222 }, revision: 4 }));
  await api.initializeApi();
  assert.equal(api.readInitialState().visitorCount, 222);
});

test('unsent local state survives reload at the same server revision', async () => {
  const offline = { ...snapshot, visitorCount: 333 };
  const { api } = await client({ 'maru-pending-save': JSON.stringify({ state: offline, revision: 2 }) },
    async () => reply({ state: snapshot, revision: 2 }));
  await api.initializeApi();
  assert.deepEqual(api.readInitialState(), offline);
});

test('conflicting pending data is preserved and initialization stops', async () => {
  const pending = JSON.stringify({ state: { ...snapshot, visitorCount: 444 }, revision: 1 });
  const { api, storage } = await client({ 'maru-pending-save': pending },
    async () => reply({ state: snapshot, revision: 2 }));
  await assert.rejects(api.initializeApi());
  assert.equal(api.getConnectionStatus().conflict, true);
  assert.equal(storage.get('maru-pending-save'), pending);
});

test('an edit during an in-flight save uses the new revision', async () => {
  let finish;
  const writes = [];
  const { api } = await client({}, async (_url, options) => {
    if (options.method === 'GET') return reply({ state: snapshot, revision: 7 });
    writes.push(JSON.parse(options.body));
    if (writes.length === 1) await new Promise(resolve => { finish = resolve; });
    return reply({ revision: 7 + writes.length });
  });
  await api.initializeApi();
  api.persistState(snapshot);
  await delay(400);
  api.persistState({ ...snapshot, visitorCount: 555 });
  finish();
  await delay(450);
  assert.deepEqual(writes.map(write => write.revision), [7, 8]);
  assert.equal(writes[1].state.visitorCount, 555);
});

test('failed saves retain local data and retry successfully', async () => {
  let attempts = 0;
  const { api, storage } = await client({}, async (_url, options) => {
    if (options.method === 'GET') return reply({ state: snapshot, revision: 0 });
    if (++attempts === 1) throw new Error('offline');
    return reply({ revision: 1 });
  });
  await api.initializeApi();
  api.persistState(snapshot);
  await delay(450);
  assert.equal(storage.has('maru-pending-save'), true);
  assert.equal(api.getConnectionStatus().error, true);
  await delay(5100);
  assert.equal(attempts, 2);
  assert.equal(storage.has('maru-pending-save'), false);
});
