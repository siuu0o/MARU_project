"""Run the existing React/FastAPI apps against a fresh, on-disk local SQLite DB.

No frontend source changes, request mocks, artwork placement or WS verification.
Run using the backend venv; provide Node and browser installed on this machine.
"""
import argparse
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[2]


def unused_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def ready(url, process):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f'Server exited before ready: {url}')
        try:
            with urlopen(url, timeout=1) as response:
                if response.status == 200:
                    return
        except OSError:
            pass
        time.sleep(0.2)
    raise TimeoutError(f'Server readiness timeout: {url}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--node', required=True, type=Path)
    parser.add_argument('--browser', default='chrome')
    parser.add_argument('--artifacts', required=True, type=Path)
    args = parser.parse_args()
    output = args.artifacts.resolve()
    output.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix='maru-live-exhibition-'))
    database = temporary / 'maru.db'
    api_port, ui_port = unused_port(), unused_port()
    while ui_port == api_port:
        ui_port = unused_port()
    api_url = f'http://127.0.0.1:{api_port}'
    ui_url = f'http://127.0.0.1:{ui_port}'
    env = {**os.environ, 'MARU_DATABASE_URL': f'sqlite:///{database}',
           'MARU_COOKIE_SECURE': 'false', 'MARU_S3_BUCKET': '',
           'AWS_EC2_METADATA_DISABLED': 'true', 'MARU_API_PROXY_TARGET': api_url,
           'MARU_SMOKE_ROOT': str(ROOT), 'MARU_SMOKE_BASE_URL': ui_url,
           'MARU_SMOKE_ARTIFACTS': str(output), 'MARU_SMOKE_BROWSER': args.browser,
           'PATH': str(args.node.resolve().parent) + os.pathsep + os.environ['PATH']}
    processes = []
    logs = []
    summary = {'status': 'RUNNING', 'apiUrl': api_url, 'uiUrl': ui_url,
               'databasePath': str(database), 'mockTransport': False,
               'placementAndWebSocketTests': 'EXCLUDED'}
    code = 1
    try:
        migration = subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'],
                                   cwd=ROOT / 'backend', env=env, capture_output=True, text=True, timeout=30)
        (output / 'migration.txt').write_text(migration.stdout + migration.stderr)
        migration.check_returncode()
        commands = [([sys.executable, '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1',
                      '--port', str(api_port), '--workers', '1'], ROOT / 'backend', 'fastapi.txt'),
                    ([str(args.node), str(ROOT / 'frontend/node_modules/vite/bin/vite.js'),
                      '--host', '127.0.0.1', '--port', str(ui_port), '--strictPort'],
                     ROOT / 'frontend', 'vite.txt')]
        for command, cwd, filename in commands:
            log = (output / filename).open('w')
            logs.append(log)
            processes.append(subprocess.Popen(command, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT))
        ready(api_url + '/api/healthz', processes[0])
        ready(ui_url, processes[1])
        command = [str(args.node), str(ROOT / 'backend/tools/live_exhibition_browser.cjs')]
        browser = subprocess.run(command, cwd=ROOT, env=env, capture_output=True, text=True, timeout=180)
        (output / 'browser-console.txt').write_text(browser.stdout + browser.stderr)
        print(browser.stdout + browser.stderr, end='', flush=True)
        browser.check_returncode()
        result = json.loads((output / 'browser-result.json').read_text())
        assert result['status'] == 'PASS'
        expected = result['expectedDatabase']
        with sqlite3.connect(database) as db:
            row = db.execute('SELECT title,description,width_m,depth_m,version FROM exhibitions WHERE id=?',
                             (result['exhibitionId'],)).fetchone()
            assert row == (expected['title'], expected['description'], 14, 9, 2), row
            layouts = db.execute('SELECT id,name,version FROM layouts WHERE exhibition_id=? ORDER BY name',
                                 (result['exhibitionId'],)).fetchall()
            assert len(layouts) == 2
            assert {item[0] for item in layouts} == {result['initialLayoutId'], result['newLayoutId']}
            assert any(item[1] == expected['layoutName'] for item in layouts)
            for table in ['artworks', 'placements', 'edit_locks']:
                assert db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0] == 0
            assert db.execute('PRAGMA journal_mode').fetchone()[0] == 'wal'
            assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
            assert db.execute('PRAGMA foreign_key_check').fetchall() == []
        summary.update(status='PASS', browserSteps=len(result['steps']),
                       database={'exhibitionRow': list(row), 'layoutRows': layouts,
                                 'journalMode': 'wal', 'integrity': 'ok', 'foreignKeyViolations': 0})
        print('PASS: actual SQLite rows match saved UI state; no artworks, placements or edit locks')
        code = 0
    except Exception as error:
        summary.update(status='FAIL', error=str(error))
        print(f'FAIL: {error}', file=sys.stderr)
    finally:
        for process in reversed(processes):
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
        for log in logs:
            log.close()
        summary['serversStopped'] = all(p.poll() is not None for p in processes)
        (output / 'summary.json').write_text(json.dumps(summary, indent=2, ensure_ascii=False) + '\n')
    return code


if __name__ == '__main__':
    sys.exit(main())
