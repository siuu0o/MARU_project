"""Two-account collaboration against unmodified Uvicorn + disposable SQLite.

Uses real cookies, invitations, CSRF, HTTP and WebSocket frames. No React UI,
AWS, file bytes or mocked transports. Ready Asset metadata is the only seed.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile
from threading import Barrier
import time
from uuid import UUID, uuid4

import httpx
from websockets.exceptions import ConnectionClosed, InvalidStatus
from websockets.sync.client import connect

from run_live_3d_placement_smoke import Probe, ROOT, seed_asset_metadata, stable, validate


def redact(value):
    if isinstance(value, dict):
        return {k: ('<redacted>' if 'token' in k.lower() or k.lower() in
                    {'password', 'cookie', 'invitepath', 'asseturl', 'posterurl'} else redact(v))
                for k, v in value.items()}
    if isinstance(value, list):
        return [redact(v) for v in value]
    return value


class Account(Probe):
    def __init__(self, url, name):
        super().__init__(url)
        self.name = name
        self.user = self.request('POST', '/api/auth/register', 201,
                                 {'email': f'{name}@example.com', 'password': 'local-only-collaboration',
                                  'name': name})['user']['id']
        self.headers = {'X-CSRF-Token': self.request('GET', '/api/auth/csrf')['csrfToken']}

    def request(self, *args, **kwargs):
        result = super().request(*args, **kwargs)
        self.exchanges[-1]['account'] = self.name
        return result


# Payload keys below implement contracts/ws.protocol.md section 2. Validate the
# complete Placement/Draft through the frozen domain schema, not generated TS.
REQUIRED = {
    'system.hello': {'protocolVersion', 'serverTime', 'geometryVersion', 'userId'},
    'presence.snapshot': {'members'}, 'presence.join': {'userId'}, 'presence.leave': {'userId'},
    'lock.granted': {'layoutId', 'artworkId', 'lockToken', 'expiresAt'},
    'lock.denied': {'layoutId', 'artworkId', 'holderUserId', 'expiresAt', 'code'},
    'lock.changed': {'layoutId', 'artworkId', 'locked'},
    'lock.renewed': {'layoutId', 'artworkId', 'expiresAt'},
    'placement.preview': {'layoutId', 'artworkId', 'placementDraft'},
    'placement.committed': {'layoutId', 'artworkId', 'placement', 'layoutVersion'},
    'layout.committed': {'layoutId', 'layoutVersion', 'action'},
    'geometry.committed': {'geometryVersion'}, 'server.error': {'code', 'message'}, 'pong': {'nonce'},
}


class Peer:
    def __init__(self, account, exhibition, layout, timeline, peers):
        self.account, self.exhibition, self.layout = account, exhibition, layout
        self.timeline, self.events = timeline, []
        self.pending = []
        cookie = '; '.join(f'{k}={v}' for k, v in account.client.cookies.items())
        self.context = ExitStack()
        self.ws = self.context.enter_context(connect(
            account.url.replace('http://', 'ws://') + f'/ws/exhibitions/{exhibition}',
            origin=account.url, additional_headers={'Cookie': cookie}, proxy=None, open_timeout=10))
        peers.append(self)
        hello = self.expect('system.hello')['payload']
        assert hello['protocolVersion'] == 'v3.0' and hello['userId'] == account.user
        self.expect('presence.snapshot')
        self.initial_scene = account.scene(layout)
        self.send('layout.subscribe', {'layoutId': layout})
        self.barrier()

    def send(self, kind, payload, event_id=None):
        msg = {'type': kind, 'eventId': event_id or str(uuid4()), 'exhibitionId': self.exhibition,
               'payload': payload, 'sentAt': datetime.now(timezone.utc).isoformat()}
        if kind != 'ping':
            msg['layoutId'] = self.layout
        self.ws.send(json.dumps(msg))
        self.timeline.append({'direction': 'send', 'account': self.account.name,
                              'atMonotonicNs': time.monotonic_ns(), 'message': redact(msg)})
        return msg['eventId']

    def read(self, timeout):
        msg = json.loads(self.ws.recv(timeout=timeout))
        assert set(msg) >= {'type', 'eventId', 'exhibitionId', 'payload', 'sentAt'}
        UUID(msg['eventId'])
        assert datetime.fromisoformat(msg['sentAt'].replace('Z', '+00:00')).tzinfo
        assert msg['exhibitionId'] == self.exhibition
        kind, payload = msg['type'], msg['payload']
        assert kind in REQUIRED and isinstance(payload, dict) and REQUIRED[kind] <= payload.keys(), msg
        if kind.startswith(('lock.', 'placement.')):
            assert msg['layoutId'] == payload['layoutId'] == self.layout
        if kind == 'placement.preview':
            validate({'$ref': '#/$defs/PlacementDraft'}, payload['placementDraft'])
        if kind == 'placement.committed' and payload['placement'] is not None:
            validate({'$ref': '#/$defs/Placement'}, payload['placement'])
        if kind == 'lock.denied':
            assert 'lockToken' not in payload
        if 'lockToken' in payload:
            assert kind == 'lock.granted'
        if kind == 'lock.changed':
            assert isinstance(payload['locked'], bool)
        self.events.append(msg)
        self.timeline.append({'direction': 'receive', 'account': self.account.name,
                              'atMonotonicNs': time.monotonic_ns(), 'message': redact(msg)})
        return msg

    def expect(self, kinds, predicate=lambda m: True):
        kinds = {kinds} if isinstance(kinds, str) else set(kinds)
        for index, msg in enumerate(self.pending):
            if msg['type'] in kinds and predicate(msg):
                return self.pending.pop(index)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            msg = self.read(max(0.01, deadline - time.monotonic()))
            if msg['type'] in kinds and predicate(msg):
                return msg
            assert msg['type'] != 'server.error', redact(msg)
            self.pending.append(msg)
        raise TimeoutError(str(kinds))

    def barrier(self):
        nonce = str(uuid4())
        self.send('ping', {'nonce': nonce})
        self.expect('pong', lambda m: m['payload']['nonce'] == nonce)

    def lock(self, art):
        self.send('lock.acquire', {'layoutId': self.layout, 'artworkId': art})
        return self.expect('lock.granted')['payload']['lockToken']

    def release(self, art, token, other):
        self.send('lock.release', {'layoutId': self.layout, 'artworkId': art, 'lockToken': token})
        for peer in (self, other):
            peer.expect('lock.changed', lambda m: m['payload']['artworkId'] == art and not m['payload']['locked'])

    def close(self):
        self.context.close()


def lock_count(database):
    with sqlite3.connect(database) as db:
        return db.execute('SELECT COUNT(*) FROM edit_locks').fetchone()[0]


def put(peer, art, token, version, draft, status=200, code=None):
    return peer.account.request('PUT', f'/api/layouts/{peer.layout}/placements/{art}', status,
                                {'expectedVersion': version, 'placement': draft},
                                {**peer.account.headers, 'X-Edit-Lock': token}, code)


def committed(peers, result):
    for peer in peers:
        event = peer.expect('placement.committed')['payload']
        assert event['placement'] == result['placement']
        assert event['layoutVersion'] == result['layoutVersion']
        scene = peer.account.scene(peer.layout)
        assert result['placement'] in scene['placements']
        assert scene['layout']['version'] == result['layoutVersion']


def collaborate(first, second, observer, art, draft, database, timeline, peers, checks):
    # Release client threads at one barrier; actual server arbitrates arrivals.
    for round_number in range(3):
        gate = Barrier(2)
        def acquire(peer):
            gate.wait(timeout=5)
            peer.send('lock.acquire', {'layoutId': peer.layout, 'artworkId': art})
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(acquire, (first, second)))
        replies = [(p, p.expect({'lock.granted', 'lock.denied'})) for p in (first, second)]
        assert sorted(m['type'] for _, m in replies) == ['lock.denied', 'lock.granted']
        holder, grant = next((p, m) for p, m in replies if m['type'] == 'lock.granted')
        other, denial = next((p, m) for p, m in replies if m['type'] == 'lock.denied')
        assert denial['payload']['code'] == 'LOCK_HELD'
        assert denial['payload']['holderUserId'] == holder.account.user
        token = grant['payload']['lockToken']
        assert lock_count(database) == 1
        checks.append(f"{draft['mode']}: concurrent acquire round {round_number + 1}: 1 grant / 1 denial / 1 DB lock")
        if round_number < 2:
            holder.release(art, token, other)
    before = stable(holder.account.scene(holder.layout))
    holder.send('lock.renew', {'layoutId': holder.layout, 'artworkId': art, 'lockToken': token})
    holder.expect('lock.renewed')
    event_id = holder.send('placement.preview', {'layoutId': holder.layout, 'artworkId': art, 'placementDraft': draft})
    preview = other.expect('placement.preview')['payload']
    assert preview == {'layoutId': holder.layout, 'artworkId': art, 'placementDraft': draft}
    assert stable(other.account.scene(other.layout)) == before
    # Replay the identical eventId after synchronization, not a timing-based skip.
    n = sum(m['type'] == 'placement.preview' for m in other.events)
    time.sleep(0.12)  # Beyond the contract's 10 Hz throttle; dedup must still suppress it.
    holder.send('placement.preview', preview, event_id=event_id)
    holder.barrier(); other.barrier()
    assert sum(m['type'] == 'placement.preview' for m in other.events) == n
    put(other, art, token, 0, draft, 423, 'LOCK_EXPIRED')  # Another user cannot use the holder's token.
    other.account.request('PUT', f'/api/layouts/{other.layout}/placements/{art}', 423,
                          {'expectedVersion': 0, 'placement': draft}, other.account.headers, 'LOCK_EXPIRED')
    assert stable(holder.account.scene(holder.layout)) == before
    saved = put(holder, art, token, 0, draft)
    assert saved['placement']['version'] == 1
    committed((holder, other), saved)
    holder.release(art, token, other)
    assert lock_count(database) == 0
    put(holder, art, token, 1, draft, 423, 'LOCK_EXPIRED')
    checks.append(f"{draft['mode']}: preview delivered once, no DB write; renewal, token privacy, commit to both, release")

    token2 = other.lock(art)
    before = stable(other.account.scene(other.layout))
    counts = [sum(m['type'] == 'placement.committed' for m in p.events) for p in (holder, other)]
    conflict = put(other, art, token2, 0, draft, 409, 'VERSION_CONFLICT')
    assert conflict['error']['details']['latestVersion'] == 1
    holder.barrier(); other.barrier()
    assert [sum(m['type'] == 'placement.committed' for m in p.events) for p in (holder, other)] == counts
    assert stable(holder.account.scene(holder.layout)) == before
    coordinate = 'offsetM' if draft['mode'] == 'wall' else 'xM'
    moved = {**draft, coordinate: draft[coordinate] + 1}
    saved2 = put(other, art, token2, 1, moved)
    assert saved2['placement']['version'] == 2
    committed((holder, other), saved2)
    # Close while owning a lock, without sending lock.release.
    other.close()
    holder.expect('lock.changed', lambda m: not m['payload']['locked'])
    holder.expect('presence.leave', lambda m: m['payload']['userId'] == other.account.user)
    assert lock_count(database) == 0
    put(other, art, token2, 2, moved, 423, 'LOCK_EXPIRED')
    token3 = holder.lock(art)
    moved3 = {**draft, coordinate: draft[coordinate] + 2}
    saved3 = put(holder, art, token3, 2, moved3)
    committed((holder,), saved3)
    # The absent account missed version 3. New hello -> authoritative GET Scene
    # -> subscribe; no old draft/token is replayed as a write.
    reconnected = Peer(other.account, holder.exhibition, holder.layout, timeline, peers)
    assert saved3['placement'] in reconnected.initial_scene['placements']
    scene = reconnected.account.scene(holder.layout)
    assert saved3['placement'] in scene['placements']
    assert scene['layout']['version'] == saved3['layoutVersion']
    reconnected.barrier()
    assert not any(m['type'] == 'placement.preview' for m in reconnected.events)
    put(reconnected, art, token2, 3, moved3, 423, 'LOCK_EXPIRED')
    assert stable(reconnected.account.scene(holder.layout)) == stable(holder.account.scene(holder.layout))
    holder.release(art, token3, reconnected)
    token4 = reconnected.lock(art)
    assert token4 != token2
    saved4 = put(reconnected, art, token4, 3, moved)
    assert saved4['placement']['version'] == 4
    committed((holder, reconnected), saved4)
    reconnected.release(art, token4, holder)
    holder.barrier(); observer.barrier()
    assert not any(m['type'].startswith(('placement.', 'lock.')) for m in observer.events)
    checks.append(f"{draft['mode']}: stale 409/no commit, disconnect cleanup, missed v3 recovered by Scene, fresh lock v4, other-layout isolation")
    return holder, reconnected


def exercise(url, database, timeline, peers, accounts, checks):
    owner, editor = (Account(url, name) for name in ('ws-owner', 'ws-editor'))
    accounts.extend((owner, editor))
    assert owner.user != editor.user
    ex = owner.request('POST', '/api/exhibitions', 201,
                        {'title': 'Two account WS acceptance', 'widthM': 12, 'depthM': 8}, owner.headers)
    eid, layout = ex['id'], ex['layoutId']
    for a in accounts:
        a.exhibition = eid
    assets = seed_asset_metadata(database, eid)
    arts = [owner.request('POST', f'/api/exhibitions/{eid}/artworks', 201,
                           {'title': kind, 'kind': kind, 'assetId': asset}, owner.headers)['id']
            for kind, asset in zip(('painting', 'sculpture'), assets)]
    editor.request('GET', f'/api/layouts/{layout}/scene', 404, code='NOT_FOUND')
    try:
        unexpected = Peer(editor, eid, layout, timeline, peers)
    except InvalidStatus as error:
        assert error.response.status_code == 403
    else:
        unexpected.close()
        raise AssertionError('Non-member WS accepted')
    invitation = owner.request('POST', f'/api/exhibitions/{eid}/invitations', 201,
                               {'role': 'view', 'expiresInDays': 1}, owner.headers)
    accepted = editor.request('POST', '/api/invitations/accept', body={'inviteToken': invitation['inviteToken']}, headers=editor.headers)
    assert accepted['role'] == 'view'
    view = Peer(editor, eid, layout, timeline, peers)
    view.send('lock.acquire', {'layoutId': layout, 'artworkId': arts[0]})
    assert view.expect('server.error')['payload']['code'] == 'FORBIDDEN'
    wall = {'mode': 'wall', 'wallId': eid + '-north', 'offsetM': 3, 'centerYM': 1.6,
            'side': 1, 'widthM': 1.1, 'heightM': 0.8, 'depthM': 0.04, 'rotationDeg': 5}
    editor.request('PUT', f'/api/layouts/{layout}/placements/{arts[0]}', 403,
                   {'expectedVersion': 0, 'placement': wall}, editor.headers, 'FORBIDDEN')
    editor.scene(layout)
    view.close()
    owner.request('PATCH', f'/api/exhibitions/{eid}/members/{editor.user}',
                   body={'role': 'edit'}, headers=owner.headers)
    members = owner.request('GET', f'/api/exhibitions/{eid}/members')['items']
    assert {m['role'] for m in members} == {'owner', 'edit'}
    checks.append('Distinct accounts: non-member REST/WS denied, view invite accepted/read-only, owner promotes edit')
    other_layout = owner.request('POST', f'/api/layouts/{layout}/duplicate', 201, {'name': 'B observer'}, owner.headers)['id']
    first, second = (Peer(a, eid, layout, timeline, peers) for a in accounts)
    observer = Peer(editor, eid, other_layout, timeline, peers)
    first.barrier(); second.barrier()
    assert any(m['type'] == 'presence.join' for m in first.events)
    floor = {'mode': 'floor', 'xM': 4, 'zM': 4, 'widthM': 1, 'heightM': 1.5, 'depthM': 0.8, 'rotationDeg': 30}
    for art, draft in zip(arts, (wall, floor)):
        first, second = collaborate(first, second, observer, art, draft, database, timeline, peers, checks)

    # Actual twenty-second TTL, not database clock mutation or monkeypatching.
    token = first.lock(arts[0])
    grant = next(m for m in reversed(first.events) if m['type'] == 'lock.granted')
    expires = datetime.fromisoformat(grant['payload']['expiresAt']).timestamp()
    before = stable(owner.scene(layout))
    time.sleep(max(0, expires - time.time()) + 0.15)
    put(first, arts[0], token, 4, wall, 423, 'LOCK_EXPIRED')
    token2 = second.lock(arts[0])
    assert stable(owner.scene(layout)) == before
    second.release(arts[0], token2, first)
    checks.append('Real 20s TTL: old PUT 423, other account reacquires, placement DB unchanged')

    # Owner revokes an active editor, proving permissions beyond initial invite.
    editor_peer = first if first.account is editor else second
    active = editor_peer.lock(arts[0])
    owner.request('PATCH', f'/api/exhibitions/{eid}/members/{editor.user}',
                   body={'role': 'view'}, headers=owner.headers)
    try:
        while True:
            editor_peer.read(5)
    except ConnectionClosed as error:
        assert error.rcvd and error.rcvd.code == 4403
    assert lock_count(database) == 0
    put(editor_peer, arts[0], active, 4, wall, 403, 'FORBIDDEN')
    editor.scene(layout)
    owner.request('PATCH', f'/api/exhibitions/{eid}/members/{editor.user}',
                   body={'role': 'edit'}, headers=owner.headers)
    checks.append('Active edit->view: WS closed 4403, DB lock removed, PUT 403, Scene still readable')
    final = stable(owner.scene(layout))
    assert stable(editor.scene(layout)) == final
    assert len(final['placements']) == 2 and {p['version'] for p in final['placements']} == {4}
    assert owner.scene(other_layout)['placements'] == []
    return final


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifacts', required=True, type=Path)
    args = parser.parse_args()
    output = args.artifacts.resolve(); output.mkdir(parents=True, exist_ok=True)
    database = Path(tempfile.mkdtemp(prefix='maru-live-ws-')) / 'collaboration.db'
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    url = f'http://127.0.0.1:{port}'
    env = {**os.environ, 'MARU_DATABASE_URL': f'sqlite:///{database}', 'MARU_COOKIE_SECURE': 'false',
           'MARU_S3_BUCKET': '', 'AWS_EC2_METADATA_DISABLED': 'true', 'PYTHONDONTWRITEBYTECODE': '1'}
    summary = {'status': 'RUNNING', 'databasePath': str(database), 'apiUrl': url,
               'sourceCommit': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
               'transportMocks': False, 'assetPreparation': 'ready metadata only; no S3 or file bytes',
               'excluded': ['React UI collaboration', 'external devices/network', 'S3', 'file rendering']}
    peers, accounts, timeline, checks = [], [], [], []
    process = None
    log = (output / 'fastapi.txt').open('w')
    try:
        migration = subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], cwd=ROOT / 'backend',
                                   env=env, capture_output=True, text=True, timeout=30)
        (output / 'migration.txt').write_text(migration.stdout + migration.stderr)
        migration.check_returncode()
        process = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1',
                                    '--port', str(port), '--workers', '1'], cwd=ROOT / 'backend', env=env,
                                   stdout=log, stderr=subprocess.STDOUT)
        with httpx.Client(trust_env=False, timeout=1) as health:
            deadline = time.monotonic() + 20
            while time.monotonic() < deadline:
                assert process.poll() is None, 'Server exited before ready'
                try:
                    if health.get(url + '/api/healthz').status_code == 200:
                        break
                except httpx.TransportError:
                    pass
                time.sleep(0.1)
            else:
                raise TimeoutError('Uvicorn readiness')
        final = exercise(url, database, timeline, peers, accounts, checks)
        with sqlite3.connect(database) as db:
            assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
            assert db.execute('PRAGMA foreign_key_check').fetchall() == []
            assert db.execute('SELECT COUNT(*) FROM users').fetchone()[0] == 2
            assert db.execute('SELECT COUNT(*) FROM placements').fetchone()[0] == 2
            assert lock_count(database) == 0
        summary.update(status='PASS', checks=checks, finalScene=final, distinctAccounts=2,
                       concurrentRaces=6, ttlSeconds=20, integrity='ok', foreignKeyViolations=0)
    except Exception as error:
        summary.update(status='FAIL', error=str(error), checks=checks)
        raise
    finally:
        for peer in peers:
            peer.close()
        if process and process.poll() is None:
            process.terminate(); process.wait(timeout=10)
        log.close()
        exchanges = [e for a in accounts for e in a.exchanges]
        for account in accounts:
            account.client.close()
        summary.update(serversStopped=process is None or process.poll() is not None,
                       httpExchanges=len(exchanges), wsReceived=sum(e['direction'] == 'receive' for e in timeline))
        (output / 'summary.json').write_text(json.dumps(redact(summary), indent=2) + '\n')
        (output / 'http-exchanges.json').write_text(json.dumps(redact(exchanges), indent=2) + '\n')
        (output / 'ws-timeline.json').write_text(json.dumps(timeline, indent=2) + '\n')
    print(f"PASS: {len(checks)} collaboration checks; {len(exchanges)} contract-checked HTTP exchanges; "
          f"{summary['wsReceived']} WS receives; 2 accounts, 6 races, actual 20s TTL")


if __name__ == '__main__':
    main()
