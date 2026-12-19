"""Verify 3D placement data through unmodified Uvicorn, HTTP, WS and file SQLite.

No UI, S3, file upload, GLB rendering or two-user collaboration is tested.
Only ready Asset metadata is seeded in a newly created disposable database.
Run with the backend Python environment and --artifacts OUTPUT_DIRECTORY.
"""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from uuid import uuid4

import httpx
from jsonschema import Draft202012Validator, FormatChecker
import yaml
from websockets.sync.client import connect

ROOT = Path(__file__).resolve().parents[2]
API = yaml.safe_load((ROOT / 'contracts/openapi.yaml').read_text())
DOMAIN = json.loads((ROOT / 'contracts/domain.schema.json').read_text())


def local_refs(value):
    if isinstance(value, dict):
        return {key: (child.replace('./domain.schema.json#/', '#/') if key == '$ref'
                      else local_refs(child)) for key, child in value.items()}
    if isinstance(value, list):
        return [local_refs(child) for child in value]
    return value


def validate(schema, value):
    Draft202012Validator({**local_refs(schema), '$defs': DOMAIN['$defs']},
                         format_checker=FormatChecker()).validate(value)


class Probe:
    def __init__(self, url):
        self.url = url
        self.client = httpx.Client(base_url=url, timeout=10, trust_env=False)
        self.exchanges = []
        self.events = []

    def request(self, method, path, status=200, body=None, headers=None, code=None):
        operation = next(methods[method.lower()] for template, methods in API['paths'].items()
                         if re.fullmatch(re.sub(r'\{[^}]+\}', '[^/]+', template), path))
        if body is not None:
            validate(operation['requestBody']['content']['application/json']['schema'], body)
        response = self.client.request(method, path, json=body, headers=headers)
        assert response.status_code == status, (method, path, response.status_code, response.text)
        data = response.json()
        validate(operation['responses'][str(status)]['content']['application/json']['schema'], data)
        if code:
            assert data['error']['code'] == code, data
        # Authentication values and signed URLs are never written to evidence.
        safe_body = {k: ('<redacted>' if k in {'password', 'csrfToken'} else v)
                     for k, v in (body or {}).items()}
        safe_data = {k: ('<redacted>' if k == 'csrfToken' else v) for k, v in data.items()}
        self.exchanges.append({'method': method, 'path': path, 'status': status,
                               'request': safe_body if body is not None else None,
                               'response': safe_data, 'contractValidated': True,
                               'csrfPresent': bool(headers and headers.get('X-CSRF-Token')),
                               'editLockPresent': bool(headers and headers.get('X-Edit-Lock'))})
        return data

    def receive(self, ws, kind, artwork=None):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            event = json.loads(ws.recv(timeout=max(0.01, deadline - time.monotonic())))
            assert event['exhibitionId'] == self.exhibition
            assert all(k in event for k in ['type', 'eventId', 'sentAt', 'payload'])
            safe = json.loads(json.dumps(event))
            if 'lockToken' in safe['payload']:
                safe['payload']['lockToken'] = '<redacted>'
            self.events.append(safe)
            assert event['type'] not in {'server.error', 'lock.denied'}, safe
            if event['type'] == kind and (artwork is None or event['payload'].get('artworkId') == artwork):
                return event['payload']
        raise TimeoutError(kind)

    def send(self, ws, kind, layout, artwork=None, **extra):
        payload = {'layoutId': layout, **extra}
        if artwork:
            payload['artworkId'] = artwork
        ws.send(json.dumps({'type': kind, 'eventId': str(uuid4()),
                            'exhibitionId': self.exhibition, 'layoutId': layout,
                            'payload': payload, 'sentAt': datetime.now(timezone.utc).isoformat()}))

    @contextmanager
    def locked(self, layout, artwork):
        cookie = '; '.join(f'{k}={v}' for k, v in self.client.cookies.items())
        with connect(self.url.replace('http://', 'ws://') + f'/ws/exhibitions/{self.exhibition}',
                     origin=self.url, additional_headers={'Cookie': cookie},
                     open_timeout=10, proxy=None) as ws:
            hello = self.receive(ws, 'system.hello')
            assert hello['protocolVersion'] == 'v3.0'
            self.receive(ws, 'presence.snapshot')
            self.send(ws, 'layout.subscribe', layout)
            self.send(ws, 'lock.acquire', layout, artwork)
            grant = self.receive(ws, 'lock.granted', artwork)
            assert grant['layoutId'] == layout and grant['expiresAt']
            token = grant['lockToken']
            yield ws, {**self.headers, 'X-Edit-Lock': token}
            self.send(ws, 'lock.release', layout, artwork, lockToken=token)
            released = self.receive(ws, 'lock.changed', artwork)
            # Discard an earlier acquire notification if present.
            if released['locked']:
                released = self.receive(ws, 'lock.changed', artwork)
            assert released['locked'] is False

    def scene(self, layout):
        return self.request('GET', f'/api/layouts/{layout}/scene')

    def save(self, layout, art, draft, version):
        with self.locked(layout, art) as (ws, headers):
            result = self.request('PUT', f'/api/layouts/{layout}/placements/{art}',
                                  body={'expectedVersion': version, 'placement': draft}, headers=headers)
            assert result['placement']['version'] == version + 1
            assert {k: result['placement'][k] for k in draft} == draft
            committed = self.receive(ws, 'placement.committed', art)
            assert committed['placement'] == result['placement']
            assert committed['layoutVersion'] == result['layoutVersion']
        scene = self.scene(layout)
        assert next(p for p in scene['placements'] if p['artworkId'] == art) == result['placement']
        assert scene['layout']['version'] == result['layoutVersion']
        return result


def stable(scene):
    return {k: v for k, v in scene.items() if k != 'issuedAt'}


def seed_asset_metadata(database, exhibition):
    """Cannot accept an existing/operator database: caller creates a fresh temp DB."""
    assets = []
    with sqlite3.connect(database) as db:
        db.execute('PRAGMA foreign_keys=ON')
        for filename, mime in [('artwork_sample.png', 'image/png'),
                               ('sculpture_sample.glb', 'model/gltf-binary')]:
            asset = str(uuid4())
            db.execute('INSERT INTO assets (id,exhibition_id,object_key,filename,mime_type,size_bytes,purpose,status) '
                       'VALUES (?,?,?,?,?,?,?,?)',
                       (asset, exhibition, f'test-only-not-uploaded/{asset}', filename, mime,
                        (ROOT / 'fixtures' / filename).stat().st_size, 'artwork', 'ready'))
            assets.append(asset)
    return assets


def exercise(probe, database):
    probe.request('POST', '/api/auth/register', 201,
                  {'email': 'three-d-smoke@example.com', 'password': 'local-only-smoke-password', 'name': '3D server probe'})
    csrf = probe.request('GET', '/api/auth/csrf')['csrfToken']
    probe.headers = {'X-CSRF-Token': csrf}
    ex = probe.request('POST', '/api/exhibitions', 201,
                       {'title': '3D server metadata smoke', 'widthM': 12, 'depthM': 8}, probe.headers)
    probe.exhibition = ex['id']
    a = ex['layoutId']
    assets = seed_asset_metadata(database, ex['id'])
    wall_art, floor_art = [probe.request('POST', f"/api/exhibitions/{ex['id']}/artworks", 201,
                         {'title': kind, 'kind': kind, 'assetId': asset}, probe.headers)['id']
                          for kind, asset in zip(['painting', 'sculpture'], assets)]
    wall = {'mode': 'wall', 'wallId': ex['id'] + '-north', 'offsetM': 3,
            'centerYM': 1.55, 'side': 1, 'widthM': 1.2, 'heightM': 0.8,
            'depthM': 0.04, 'rotationDeg': 0}
    floor = {'mode': 'floor', 'xM': 4, 'zM': 4, 'widthM': 1, 'heightM': 1.5,
             'depthM': 0.8, 'rotationDeg': 0}
    for art, draft in [(wall_art, wall), (floor_art, floor)]:
        before = stable(probe.scene(a))
        probe.request('PUT', f'/api/layouts/{a}/placements/{art}', 423,
                      {'expectedVersion': 0, 'placement': draft}, probe.headers, 'LOCK_EXPIRED')
        assert stable(probe.scene(a)) == before
        probe.save(a, art, draft, 0)
    b = probe.request('POST', f'/api/layouts/{a}/duplicate', 201, {'name': 'B'}, probe.headers)['id']
    before_b = stable(probe.scene(b))
    assert len(before_b['placements']) == 2
    for art, draft in [(wall_art, {**wall, 'offsetM': 4.25, 'centerYM': 1.8,
                                   'widthM': 1.1, 'heightM': 0.9, 'depthM': 0.05, 'rotationDeg': 10}),
                        (floor_art, {**floor, 'xM': 6, 'zM': 5, 'widthM': 1.2,
                                     'heightM': 1.8, 'depthM': 1, 'rotationDeg': 35})]:
        probe.save(a, art, draft, 1)
        assert stable(probe.scene(b)) == before_b
        with probe.locked(a, art) as (_, headers):
            before = stable(probe.scene(a))
            path = f'/api/layouts/{a}/placements/{art}'
            conflict = probe.request('PUT', path, 409,
                                     {'expectedVersion': 1, 'placement': draft}, headers, 'VERSION_CONFLICT')
            assert conflict['error']['details']['latestVersion'] == 2
            bad = {**draft, **({'offsetM': 100} if draft['mode'] == 'wall' else {'xM': 100})}
            probe.request('PUT', path, 422, {'expectedVersion': 2, 'placement': bad}, headers, 'INVALID_PLACEMENT')
            probe.request('PUT', path, 403, {'expectedVersion': 2, 'placement': draft},
                          {**headers, 'X-CSRF-Token': 'invalid-token'})
            probe.request('PUT', path, 423, {'expectedVersion': 2, 'placement': draft},
                          {**headers, 'X-Edit-Lock': 'invalid-token'}, 'LOCK_EXPIRED')
            assert stable(probe.scene(a)) == before
    # Editing B's copies must also preserve A, including both placement versions.
    before_a = stable(probe.scene(a))
    probe.save(b, wall_art, {**wall, 'offsetM': 2, 'centerYM': 1.6, 'side': -1, 'rotationDeg': -5}, 1)
    probe.save(b, floor_art, {**floor, 'xM': 3, 'zM': 5, 'rotationDeg': -30}, 1)
    assert stable(probe.scene(a)) == before_a
    final = {a: stable(probe.scene(a)), b: stable(probe.scene(b))}
    for layout, scene in final.items():
        placements = probe.request('GET', f'/api/layouts/{layout}/placements')
        assert placements['items'] == scene['placements']
        assert placements['layoutVersion'] == scene['layout']['version']
    return final


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifacts', required=True, type=Path)
    args = parser.parse_args()
    output = args.artifacts.resolve()
    output.mkdir(parents=True, exist_ok=True)
    # A fresh directory for each run; never read .env or accept an operator DB URL.
    temporary = Path(tempfile.mkdtemp(prefix='maru-live-3d-'))
    database = temporary / 'day8-3d.db'
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    url = f'http://127.0.0.1:{port}'
    env = {**os.environ, 'MARU_DATABASE_URL': f'sqlite:///{database}',
           'MARU_COOKIE_SECURE': 'false', 'MARU_S3_BUCKET': '',
           'AWS_EC2_METADATA_DISABLED': 'true', 'PYTHONDONTWRITEBYTECODE': '1'}
    summary = {'status': 'RUNNING', 'databasePath': str(database), 'apiUrl': url,
               'sourceCommit': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
               'transportMocks': False, 'assetPreparation': 'ready metadata seeded; no file bytes or S3',
               'excluded': ['3D UI', 'file upload', 'S3', 'GLB rendering', 'two-user collaboration']}
    process = None
    probe = Probe(url)
    log = (output / 'fastapi.txt').open('w')
    try:
        migration = subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'],
                                   cwd=ROOT / 'backend', env=env, capture_output=True, text=True, timeout=30)
        (output / 'migration.txt').write_text(migration.stdout + migration.stderr)
        migration.check_returncode()
        def start():
            return subprocess.Popen([sys.executable, '-m', 'uvicorn', 'app.main:app', '--host',
                                     '127.0.0.1', '--port', str(port), '--workers', '1'],
                                    cwd=ROOT / 'backend', env=env, stdout=log, stderr=subprocess.STDOUT)
        def ready():
            deadline = time.monotonic() + 20
            while time.monotonic() < deadline:
                assert process.poll() is None, 'Server exited before ready'
                try:
                    if probe.client.get('/api/healthz').status_code == 200:
                        return
                except httpx.TransportError:
                    pass
                time.sleep(0.1)
            raise TimeoutError('Uvicorn readiness')
        process = start()
        ready()
        final = exercise(probe, database)
        process.terminate()
        process.wait(timeout=10)
        # Cold process restart on the same file DB, then a fresh authenticated session.
        probe.client.cookies.clear()
        process = start()
        ready()
        probe.request('POST', '/api/auth/login', body={'email': 'three-d-smoke@example.com',
                                                      'password': 'local-only-smoke-password'})
        for layout, expected in final.items():
            assert stable(probe.scene(layout)) == expected
        with sqlite3.connect(database) as db:
            db.row_factory = sqlite3.Row
            assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
            assert db.execute('PRAGMA foreign_key_check').fetchall() == []
            assert db.execute('SELECT COUNT(*) FROM placements').fetchone()[0] == 4
            assert db.execute('SELECT COUNT(*) FROM edit_locks').fetchone()[0] == 0
            assert [row[0] for row in db.execute('SELECT DISTINCT version FROM placements')] == [2]
            columns = {'id': 'id', 'layoutId': 'layout_id', 'artworkId': 'artwork_id',
                       'mode': 'mode', 'version': 'version', 'widthM': 'width_m',
                       'heightM': 'height_m', 'depthM': 'depth_m', 'rotationDeg': 'rotation_deg',
                       'wallId': 'wall_id', 'offsetM': 'offset_m', 'centerYM': 'center_y_m',
                       'side': 'side', 'xM': 'x_m', 'zM': 'z_m'}
            for scene in final.values():
                for placement in scene['placements']:
                    row = db.execute('SELECT * FROM placements WHERE id=?', (placement['id'],)).fetchone()
                    assert {key: row[columns[key]] for key in placement} == placement
                    unused = ['x_m', 'z_m'] if placement['mode'] == 'wall' else ['wall_id', 'offset_m', 'center_y_m', 'side']
                    assert all(row[key] is None for key in unused)
        summary.update(status='PASS', httpExchanges=len(probe.exchanges), wsEvents=len(probe.events),
                       placementCount=4, placementVersions=[2], coldRestartAndLogin=True,
                       integrity='ok', foreignKeyViolations=0, locksAfterRelease=0, finalScenes=final)
    except Exception as error:
        summary.update(status='FAIL', error=str(error))
        raise
    finally:
        if process and process.poll() is None:
            process.terminate()
            process.wait(timeout=10)
        log.close()
        probe.client.close()
        summary['serversStopped'] = process is None or process.poll() is not None
        (output / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n')
        (output / 'http-exchanges.json').write_text(json.dumps(probe.exchanges, indent=2) + '\n')
        (output / 'ws-events.json').write_text(json.dumps(probe.events, indent=2) + '\n')
    print(f"PASS: {len(probe.exchanges)} schema-checked HTTP exchanges; wall/floor create/update, "
          'locks, conflicts, AB independence, cold restart and file SQLite integrity')


if __name__ == '__main__':
    main()
