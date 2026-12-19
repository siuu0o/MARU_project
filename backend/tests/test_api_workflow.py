"""Exercise previously uncovered REST operations with real HTTP and mocked S3 only."""
from io import BytesIO
from pathlib import Path
from fastapi.testclient import TestClient
from app.main import app
from test_api import test_client, register, create_exhibition, ws_event
from test_rest_contract import seed_artwork


def test_membership_invite_expiry_and_geometry_workflow(test_client):
    client,factory=test_client;csrf=register(client,'workflow-owner@example.com','Owner');ex=create_exhibition(client,csrf);h={'X-CSRF-Token':csrf}
    assert client.get('/api/healthz').status_code==200
    assert client.get('/api/exhibitions',params={'scope':'mine'}).status_code==200
    assert TestClient(app).get('/api/exhibitions',params={'scope':'public'}).status_code==200
    g=client.get(f"/api/exhibitions/{ex['id']}/geometry").json()
    body={k:g[k] for k in ['widthM','depthM','walls','doors']};body['expectedVersion']=1
    r=client.put(f"/api/exhibitions/{ex['id']}/geometry",headers=h,json=body);assert r.status_code==200,r.text
    token=client.post(f"/api/exhibitions/{ex['id']}/invitations",headers=h,json={'role':'edit'}).json()['inviteToken']
    member=TestClient(app);mcsrf=register(member,'workflow-member@example.com','Member');uid=member.get('/api/auth/me').json()['id']
    r=member.post('/api/invitations/accept',headers={'X-CSRF-Token':mcsrf},json={'inviteToken':token});assert r.status_code==200
    assert member.post('/api/invitations/accept',headers={'X-CSRF-Token':mcsrf},json={'inviteToken':token}).status_code==409
    r=client.get(f"/api/exhibitions/{ex['id']}/members");assert r.status_code==200
    assert {v['role'] for v in r.json()['items']}=={'owner','edit'}
    path=f"/api/exhibitions/{ex['id']}/members/{uid}"
    assert client.patch(path,headers=h,json={'role':'view'}).status_code==200
    assert client.delete(path,headers=h).status_code==204
    assert member.get(f"/api/layouts/{ex['layoutId']}/scene").status_code==404
    from app.models import Invitation
    from datetime import datetime,timedelta,timezone
    token=client.post(f"/api/exhibitions/{ex['id']}/invitations",headers=h,json={'role':'view'}).json()['inviteToken']
    with factory() as db:
        for invitation in db.query(Invitation).all(): invitation.expires_at=datetime.now(timezone.utc)-timedelta(seconds=1)
        db.commit()
    assert member.post('/api/invitations/accept',headers={'X-CSRF-Token':mcsrf},json={'inviteToken':token}).status_code==409


def test_upload_complete_artwork_and_layout_lifecycle(test_client,monkeypatch):
    client,factory=test_client;csrf=register(client,'asset-workflow@example.com','Owner');ex=create_exhibition(client,csrf);h={'X-CSRF-Token':csrf}
    from app.api import assets_artworks
    image=(Path(__file__).resolve().parents[2]/'fixtures/artwork_sample.png').read_bytes()
    class S3:
        def generate_presigned_url(self,*args,**kwargs): return 'https://example.com/private-object'
        def head_object(self,**kwargs): return {'ContentLength':len(image),'ContentType':'image/png'}
        def get_object(self,**kwargs): return {'Body':BytesIO(image)}
    monkeypatch.setattr(assets_artworks,'_s3',lambda:S3())
    r=client.post('/api/assets/uploads',headers=h,json={'exhibitionId':ex['id'],'purpose':'artwork','filename':'image.png','mimeType':'image/png','sizeBytes':len(image)})
    assert r.status_code==201; asset=r.json()['assetId']
    assert client.post(f'/api/assets/{asset}/complete',headers=h,json={'sizeBytes':len(image)}).status_code==200
    assert client.get(f'/api/assets/{asset}/read-url').status_code==200
    r=client.post(f"/api/exhibitions/{ex['id']}/artworks",headers=h,json={'title':'Uploaded','kind':'painting','assetId':asset});assert r.status_code==201
    art=r.json()['id'];assert client.get(f"/api/exhibitions/{ex['id']}/artworks").status_code==200
    lid=ex['layoutId'];path=f'/api/layouts/{lid}/placements/{art}'
    with client.websocket_connect(f"/ws/exhibitions/{ex['id']}",headers={'origin':'http://testserver'}) as ws:
        ws.receive_json();ws.receive_json()
        ws.send_json(ws_event('layout.subscribe',ex['id'],{'layoutId':lid}))
        ws.send_json(ws_event('lock.acquire',ex['id'],{'layoutId':lid,'artworkId':art},layoutId=lid))
        token=ws.receive_json()['payload']['lockToken'];draft={'mode':'wall','wallId':f"{ex['id']}-north",'offsetM':2,'centerYM':1.5,'side':1,'widthM':1,'heightM':0.8,'depthM':0.03,'rotationDeg':0}
        assert client.put(path,headers={**h,'X-Edit-Lock':token},json={'expectedVersion':0,'placement':draft}).status_code==200
        ws.receive_json()
        r=client.post(f'/api/layouts/{lid}/duplicate',headers=h,json={'name':'B'});assert r.status_code==201;duplicate=r.json()['id'];ws.receive_json()
        assert client.get(f'/api/layouts/{duplicate}/placements').json()['items'][0]['offsetM']==2
        # AT-04: editing A after duplication must preserve B's independent scene.
        scene_b_before = client.get(f'/api/layouts/{duplicate}/scene').json()
        moved = client.put(path, headers={**h, 'X-Edit-Lock': token},
                           json={'expectedVersion': 1, 'placement': {**draft, 'offsetM': 3}})
        assert moved.status_code == 200
        ws.receive_json()
        scene_a = client.get(f'/api/layouts/{lid}/scene').json()
        scene_b_after = client.get(f'/api/layouts/{duplicate}/scene').json()
        assert scene_a['placements'][0]['offsetM'] == 3
        assert scene_a['placements'][0]['version'] == 2
        assert scene_a['layout']['version'] == moved.json()['layoutVersion']
        assert scene_b_after['placements'] == scene_b_before['placements']
        assert scene_b_after['layout'] == scene_b_before['layout']
        assert scene_b_after['geometry'] == scene_a['geometry']
        assert client.request('DELETE',path,headers=h,json={'expectedVersion':2}).status_code==200;ws.receive_json()
        # B still references the boundary wall after A's placement is removed.
        g=client.get(f"/api/exhibitions/{ex['id']}/geometry").json()
        body={k:g[k] for k in ['widthM','depthM','walls','doors']};body['expectedVersion']=g['geometryVersion'];next(w for w in body['walls'] if w['id'].endswith('-north'))['heightM']=3.5
        rejected = client.put(f"/api/exhibitions/{ex['id']}/geometry", headers=h, json=body)
        assert rejected.status_code == 409
        assert rejected.json()['error']['code'] == 'WALL_HAS_PLACEMENTS'
        assert client.get(f'/api/layouts/{duplicate}/scene').json()['geometry'] == scene_b_after['geometry']
        assert client.get(f'/api/layouts/{duplicate}/scene').json()['placements'] == scene_b_after['placements']
        assert client.delete(f'/api/layouts/{duplicate}',headers=h).status_code==204;ws.receive_json()
