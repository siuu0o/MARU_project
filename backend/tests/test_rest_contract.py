from copy import deepcopy
from uuid import uuid4
import pytest
from fastapi.openapi.utils import get_openapi
from app.main import app
from app.models import Asset, Artwork, Placement, Layout, Member, Exhibition
from contract_support import CONTRACT, METHODS, canonical, validate_response
from test_api import test_client, register, create_exhibition


def raw_openapi():
    return get_openapi(title=app.title, version=app.version, routes=app.routes)


def test_live_route_inventory_is_bidirectional():
    expected = {(p, m) for p, ops in CONTRACT['paths'].items() for m in ops if m in METHODS}
    actual = {(p, m) for p, ops in raw_openapi()['paths'].items() for m in ops if m in METHODS}
    assert actual == expected, {'missing': expected-actual, 'extra': actual-expected}
    # 47 v3 + rename (ADR-0003) + report.pdf (ADR-0005) + 5 P2 ops (ADR-0006) + 5 final-layout request ops (ADR-0010/0011)
    assert len(actual) == 62


OPERATIONS = [(p, m) for p, ops in CONTRACT['paths'].items() for m in ops if m in METHODS]


@pytest.mark.parametrize('path,method', OPERATIONS)
def test_native_request_schema_matches_contract(path, method):
    raw = raw_openapi(); live = raw['paths'][path][method]; expected = CONTRACT['paths'][path][method]
    b1, b2 = live.get('requestBody'), expected.get('requestBody')
    assert bool(b1) == bool(b2)
    if b1:
        assert b1.get('required', False) == b2.get('required', False)
        assert canonical(b1['content']['application/json']['schema'], raw) == canonical(b2['content']['application/json']['schema'], CONTRACT)
    for param in expected.get('parameters', []):
        if param['in'] != 'path': continue
        actual = next(p for p in live['parameters'] if p['in'] == 'path' and p['name'] == param['name'])
        assert canonical(actual['schema'], raw) == canonical(param['schema'], CONTRACT)


def seed_artwork(factory, ex, kind='painting'):
    asset, art = str(uuid4()), str(uuid4())
    with factory() as db:
        db.add(Asset(id=asset, exhibition_id=ex['id'], object_key=f'test/{asset}', filename='piece.png', mime_type='image/png', size_bytes=32, purpose='artwork', status='ready'))
        db.add(Artwork(id=art, exhibition_id=ex['id'], asset_id=asset, title='Original', kind=kind)); db.commit()
    return art


def test_artwork_patch_delete_across_layouts_permissions_and_public_lock(test_client):
    client, factory = test_client
    csrf = register(client, 'art-owner@example.com', 'Owner'); ex = create_exhibition(client, csrf); art = seed_artwork(factory, ex)
    path = f"/api/exhibitions/{ex['id']}/artworks/{art}"; cp = '/api/exhibitions/{id}/artworks/{artworkId}'
    for title in ['', '   ', 'x'*121, None]:
        r = client.patch(path, headers={'X-CSRF-Token':csrf}, json={'title':title})
        assert r.status_code == 422; validate_response(r,cp,'patch')
    for headers in [{}, {'X-CSRF-Token':'wrong'}, {'X-CSRF-Token':csrf,'Origin':'https://evil.example'}]:
        assert client.patch(path,headers=headers,json={'title':'Attack'}).status_code == 403
        assert client.delete(path,headers=headers).status_code == 403
    r=client.patch(path,headers={'X-CSRF-Token':csrf},json={'title':'Renamed'})
    assert r.status_code == 200 and r.json()['title']=='Renamed'; validate_response(r,cp,'patch')
    other=create_exhibition(client,csrf)
    assert client.patch(f"/api/exhibitions/{other['id']}/artworks/{art}",headers={'X-CSRF-Token':csrf},json={'title':'Wrong'}).status_code==404
    b_id=str(uuid4())
    with factory() as db:
        db.add(Layout(id=b_id,exhibition_id=ex['id'],name='B',version=1))
        db.add(Placement(id=str(uuid4()),layout_id=b_id,artwork_id=art,mode='wall',wall_id=f"{ex['id']}-north",offset_m=2,center_y_m=1.5,side=1,width_m=1,height_m=0.8,depth_m=0.03,rotation_deg=0)); db.commit()
    r=client.delete(path,headers={'X-CSRF-Token':csrf}); assert r.status_code==409; validate_response(r,cp,'delete')
    with factory() as db:
        assert db.get(Artwork,art).title=='Renamed'
        db.delete(db.query(Placement).filter_by(artwork_id=art).one()); db.commit()
    vc=register(client,'viewer@example.com','Viewer'); uid=client.get('/api/auth/me').json()['id']
    with factory() as db:
        db.add(Member(id=str(uuid4()),exhibition_id=ex['id'],user_id=uid,role='view')); db.commit()
    assert client.delete(path,headers={'X-CSRF-Token':vc}).status_code==403
    client.post('/api/auth/login',json={'email':'art-owner@example.com','password':'a-long-test-password'})
    csrf=client.get('/api/auth/csrf').json()['csrfToken']
    r=client.delete(path,headers={'X-CSRF-Token':csrf}); assert r.status_code==204; validate_response(r,cp,'delete')
    with factory() as db: assert db.get(Artwork,art) is None
    art2=seed_artwork(factory,ex)
    with factory() as db: db.get(Exhibition,ex['id']).visibility='public'; db.commit()
    path=f"/api/exhibitions/{ex['id']}/artworks/{art2}"
    assert client.patch(path,headers={'X-CSRF-Token':csrf},json={'title':'No'}).status_code==409
    assert client.delete(path,headers={'X-CSRF-Token':csrf}).status_code==409


def test_exhibition_null_and_validation_error_shape(test_client):
    client,_=test_client; csrf=register(client,'null@example.com','Owner'); ex=create_exhibition(client,csrf)
    for field in ['title','description']:
        r=client.patch(f"/api/exhibitions/{ex['id']}",headers={'X-CSRF-Token':csrf},json={'expectedVersion':1,field:None})
        assert r.status_code==422; validate_response(r,'/api/exhibitions/{id}','patch')
    assert client.get(f"/api/exhibitions/{ex['id']}").json()['version']==1
    r=client.patch(f"/api/exhibitions/{ex['id']}",headers={'X-CSRF-Token':csrf},json={'expectedVersion':1})
    assert r.status_code==200; validate_response(r,'/api/exhibitions/{id}','patch')


@pytest.mark.parametrize('purpose,mime,size,filename,expected',[
 ('artwork','image/png',8388608,'art.png',201),('artwork','image/png',8388609,'art.png',422),
 ('artwork','model/gltf-binary',15728640,'art.glb',201),('artwork','model/gltf-binary',15728641,'art.glb',422),
 ('artwork','application/octet-stream',12,'art.glb',422),('artwork','image/webp',12,'art.webp',422),
 ('poster','model/gltf-binary',12,'art.glb',422),('floorplan','image/webp',8388608,'plan.webp',201),('floorplan','image/webp',8388609,'plan.webp',422)])
def test_upload_purpose_limits(test_client,monkeypatch,purpose,mime,size,filename,expected):
    client,_=test_client; csrf=register(client,'upload@example.com','Owner'); ex=create_exhibition(client,csrf)
    from app.api import assets_artworks
    class FakeS3:
        def generate_presigned_url(self,*args,**kwargs): return 'https://example.com/upload'
    monkeypatch.setattr(assets_artworks,'_s3',lambda:FakeS3())
    r=client.post('/api/assets/uploads',headers={'X-CSRF-Token':csrf},json={'exhibitionId':ex['id'],'purpose':purpose,'filename':filename,'mimeType':mime,'sizeBytes':size})
    assert r.status_code==expected,r.text; validate_response(r,'/api/assets/uploads','post')


@pytest.mark.parametrize('days,expected',[(0,422),(1,201),(7,201),(8,422),(None,422)])
def test_invite_expiry_boundaries(test_client,days,expected):
    client,_=test_client; csrf=register(client,'invite@example.com','Owner'); ex=create_exhibition(client,csrf)
    r=client.post(f"/api/exhibitions/{ex['id']}/invitations",headers={'X-CSRF-Token':csrf},json={'role':'edit','expiresInDays':days})
    assert r.status_code==expected; validate_response(r,'/api/exhibitions/{id}/invitations','post')


def test_geometry_model_validator_returns_contract_error(test_client):
    client,_=test_client; csrf=register(client,'geometry@example.com','Owner'); ex=create_exhibition(client,csrf)
    g=client.get(f"/api/exhibitions/{ex['id']}/geometry").json(); body={k:g[k] for k in ['widthM','depthM','walls','doors']}; body['expectedVersion']=1
    for field,values in [('widthM',[0.59,3.01]),('heightM',[1.79,3.01])]:
        for v in values:
            invalid=deepcopy(body); invalid['doors'][0][field]=v
            r=client.put(f"/api/exhibitions/{ex['id']}/geometry",headers={'X-CSRF-Token':csrf},json=invalid)
            assert r.status_code==422,r.text; validate_response(r,'/api/exhibitions/{id}/geometry','put')
    body['doors'][0]['wallId']='missing'
    r=client.put(f"/api/exhibitions/{ex['id']}/geometry",headers={'X-CSRF-Token':csrf},json=body)
    assert r.status_code==422,r.text; validate_response(r,'/api/exhibitions/{id}/geometry','put')


def test_native_security_dependencies_and_published_schema_resolve():
    raw=raw_openapi()
    for path,method in OPERATIONS:
        op=CONTRACT['paths'][path][method]; actual=raw['paths'][path][method]
        if op.get('security'):
            assert actual.get('security',[])==op['security'],(path,method)
        elif actual.get('security'):
            # These operations inspect an optional session; csrf returns its documented 401.
            assert (path,method) in {('/api/auth/csrf','get'),('/api/exhibitions','get'),('/api/exhibitions/{id}','get')}
        expected_headers={p['name'].lower() for p in op.get('parameters',[]) if p['in']=='header'}
        actual_headers={p['name'].lower() for p in actual.get('parameters',[]) if p['in']=='header'}
        assert expected_headers <= actual_headers,(path,method)
    published=app.openapi()
    from contract_support import resolve
    # All advertised references resolve without an unserved domain-schema URL.
    resolve(published,published)
    assert published['components']['securitySchemes']['maruSession']['name']=='maru_session'


def test_guest_bearer_empty_body_and_error_contract(test_client):
    client,_=test_client; csrf=register(client,'guest-owner@example.com','Owner'); ex=create_exhibition(client,csrf)
    art=seed_artwork(test_client[1],ex)
    with test_client[1]() as db:
        db.add(Placement(id=str(uuid4()),layout_id=ex['layoutId'],artwork_id=art,mode='wall',wall_id=f"{ex['id']}-north",offset_m=2,center_y_m=1.5,side=1,width_m=1,height_m=0.8,depth_m=0.03,rotation_deg=0)); db.get(Exhibition,ex['id']).final_layout_id=ex['layoutId']; db.commit()
    r=client.patch(f"/api/exhibitions/{ex['id']}/visibility",headers={'X-CSRF-Token':csrf},json={'visibility':'public','expectedVersion':1})
    assert r.status_code==200
    r=client.post('/api/visits/start',json={'exhibitionId':ex['id'],'consent':{'accepted':True,'version':'v1'}})
    assert r.status_code==201; validate_response(r,'/api/visits/start','post')
    visit=r.json(); sid=visit['sessionId']; headers={'Authorization':f"Bearer {visit['visitToken']}"}
    for action in ['finish','revoke']:
        path=f'/api/visits/{sid}/{action}'; cp=f'/api/visits/{{sessionId}}/{action}'
        for payload in [None,{'extra':True}]:
            r=client.post(path,headers=headers,**({} if payload is None else {'json':payload}))
            assert r.status_code==422,r.text; validate_response(r,cp,'post')
        r=client.post(path,json={}); assert r.status_code==401; validate_response(r,cp,'post')
        r=client.post(path,headers=headers,json={}); assert r.status_code==200; validate_response(r,cp,'post')
    r=client.get(f'/api/visits/{sid}/scene',headers=headers)
    assert r.status_code==404; validate_response(r,'/api/visits/{sessionId}/scene','get')


@pytest.mark.parametrize('action',['finish','revoke'])
@pytest.mark.xfail(strict=True, reason='ADR-0001: shared contract omits invalid-body 422; requires two-person approval')
def test_pending_invalid_visit_body_response_documentation(action):
    assert '422' in CONTRACT['paths'][f'/api/visits/{{sessionId}}/{action}']['post']['responses']


@pytest.mark.parametrize('path,method',[(p,m) for p,m in OPERATIONS if CONTRACT['paths'][p][m].get('security')==[{'maruSession':[]}]])
def test_every_protected_operation_rejects_missing_session(test_client,path,method):
    import re
    client,_=test_client
    url=re.sub(r'\{[^}]+\}','missing',path)
    response=client.request(method,url,json={} if method in {'post','put','patch','delete'} else None)
    assert response.status_code==401,response.text


@pytest.mark.parametrize('field,value',[('widthM','12'),('widthM',True),('depthM',[]),('title',12)])
def test_runtime_json_types_are_not_coerced(test_client,field,value):
    client,_=test_client;csrf=register(client,'types@example.com','Owner')
    body={'title':'Gallery','widthM':12,'depthM':8,field:value}
    assert client.post('/api/exhibitions',headers={'X-CSRF-Token':csrf},json=body).status_code==422


def test_true_literal_and_integer_wire_types(test_client):
    client,_=test_client;csrf=register(client,'literal@example.com','Owner');ex=create_exhibition(client,csrf);h={'X-CSRF-Token':csrf}
    assert client.post(f"/api/exhibitions/{ex['id']}/layouts",headers=h,json={'name':'B','empty':1}).status_code==422
    for value in ['7',True]:
        assert client.post(f"/api/exhibitions/{ex['id']}/invitations",headers=h,json={'role':'edit','expiresInDays':value}).status_code==422


def test_schema_audit_detects_constraints_on_title_and_description_fields():
    expected=CONTRACT['paths']['/api/exhibitions']['post']['requestBody']['content']['application/json']['schema']
    for field in ['title','description']:
        changed=deepcopy(expected);changed['properties'][field]['maxLength']+=1
        assert canonical(changed,CONTRACT)!=canonical(expected,CONTRACT)
