"""ADR-0003: PATCH /api/layouts/{id} renames a layout only."""
from uuid import uuid4

from app.models import Exhibition, Layout, Member
from contract_support import validate_response
from test_api import test_client, register, create_exhibition  # noqa: F401

CP = '/api/layouts/{id}'


def test_rename_changes_only_name_and_validates(test_client):
    client, factory = test_client
    csrf = register(client, 'rename-owner@example.com', 'Owner')
    ex = create_exhibition(client, csrf)
    layout_id = ex['layoutId']
    with factory() as db:
        version = db.get(Layout, layout_id).version
    path = f'/api/layouts/{layout_id}'
    r = client.patch(path, headers={'X-CSRF-Token': csrf}, json={'name': '  동선 개선안  '})
    assert r.status_code == 200, r.text; validate_response(r, CP, 'patch')
    assert r.json()['name'] == '동선 개선안' and r.json()['version'] == version and r.json()['id'] == layout_id
    listed = client.get(f"/api/exhibitions/{ex['id']}/layouts").json()['items']
    assert [l['name'] for l in listed if l['id'] == layout_id] == ['동선 개선안']
    for body in [{'name': ''}, {'name': '   '}, {'name': 'x' * 41}, {'name': None}, {}, {'name': 'ok', 'extra': 1}]:
        r = client.patch(path, headers={'X-CSRF-Token': csrf}, json=body)
        assert r.status_code == 422, (body, r.text); validate_response(r, CP, 'patch')
    assert client.patch(path, headers={'X-CSRF-Token': csrf}, json={'name': 'x' * 40}).status_code == 200
    for headers in [{}, {'X-CSRF-Token': 'wrong'}]:
        assert client.patch(path, headers=headers, json={'name': 'Attack'}).status_code == 403
    r = client.patch(f'/api/layouts/{uuid4()}', headers={'X-CSRF-Token': csrf}, json={'name': 'Missing'})
    assert r.status_code == 404; validate_response(r, CP, 'patch')
    with factory() as db:
        assert db.get(Layout, layout_id).name == 'x' * 40


def test_rename_requires_edit_role_and_respects_public_lock(test_client):
    client, factory = test_client
    owner_csrf = register(client, 'rename-owner2@example.com', 'Owner')
    ex = create_exhibition(client, owner_csrf)
    path = f"/api/layouts/{ex['layoutId']}"
    viewer_csrf = register(client, 'rename-viewer@example.com', 'Viewer')
    viewer_id = client.get('/api/auth/me').json()['id']
    with factory() as db:
        db.add(Member(id=str(uuid4()), exhibition_id=ex['id'], user_id=viewer_id, role='view')); db.commit()
    r = client.patch(path, headers={'X-CSRF-Token': viewer_csrf}, json={'name': 'Viewer edit'})
    assert r.status_code == 403; validate_response(r, CP, 'patch')
    stranger_csrf = register(client, 'rename-stranger@example.com', 'Stranger')
    assert client.patch(path, headers={'X-CSRF-Token': stranger_csrf}, json={'name': 'No'}).status_code == 404
    client.post('/api/auth/login', json={'email': 'rename-owner2@example.com', 'password': 'a-long-test-password'})
    owner_csrf = client.get('/api/auth/csrf').json()['csrfToken']
    with factory() as db:
        db.get(Exhibition, ex['id']).visibility = 'public'; db.commit()
    r = client.patch(path, headers={'X-CSRF-Token': owner_csrf}, json={'name': 'Public'})
    assert r.status_code == 409 and r.json()['error']['code'] == 'PUBLIC_LOCKED'; validate_response(r, CP, 'patch')
    with factory() as db:
        assert db.get(Layout, ex['layoutId']).name != 'Public'


def test_rename_broadcasts_layout_committed_renamed(test_client):
    client, _ = test_client
    csrf = register(client, 'rename-ws@example.com', 'Owner')
    ex = create_exhibition(client, csrf)
    with client.websocket_connect(f"/ws/exhibitions/{ex['id']}", headers={"origin": "http://testserver"}) as ws:
        assert ws.receive_json()['type'] == 'system.hello'
        assert client.patch(f"/api/layouts/{ex['layoutId']}", headers={'X-CSRF-Token': csrf},
                            json={'name': 'Live'}).status_code == 200
        for _ in range(5):
            event = ws.receive_json()
            if event['type'] == 'layout.committed':
                break
        assert event['payload']['action'] == 'renamed' and event['payload']['layoutId'] == ex['layoutId']
