import asyncio
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import sessionmaker

from app.models import EditLock, Placement, User, Member
from app.ws.hub import Client, WebSocketHub, now_utc
from test_api import test_client, register, create_exhibition, ws_event
from test_rest_contract import seed_artwork


class Socket:
    def __init__(self): self.messages=[]
    async def send_json(self,message): self.messages.append(message)


def setup_clients(test_client,monkeypatch):
    client,factory=test_client; csrf=register(client,'ws-owner@example.com','Owner'); ex=create_exhibition(client,csrf)
    art=seed_artwork(factory,ex); sculpture=seed_artwork(factory,ex,'sculpture')
    owner=client.get('/api/auth/me').json()['id']
    from importlib import import_module
    module=import_module('app.ws.hub'); monkeypatch.setattr(module,'SessionLocal',factory)
    hub=WebSocketHub()
    from app.api import geometry_layout
    monkeypatch.setattr(geometry_layout,'hub',hub)
    sockets=[Socket(),Socket()]
    with factory() as db: user=db.get(User,owner)
    clients=[Client(s,ex['id'],user,subscribed={ex['layoutId']}) for s in sockets]
    hub.clients={c.socket:c for c in clients}
    return client,factory,csrf,ex,art,sculpture,hub,clients


def message(kind,ex,art,**payload):
    return ws_event(kind,ex['id'],{'layoutId':ex['layoutId'],'artworkId':art,**payload},layoutId=ex['layoutId'])


def draft(ex,**updates):
    return {'mode':'wall','wallId':f"{ex['id']}-north",'offsetM':2,'centerYM':1.5,'side':1,
            'widthM':1,'heightM':0.8,'depthM':0.03,'rotationDeg':0,**updates}


def test_preview_shape_geometry_mode_and_nonpersistence(test_client,monkeypatch):
    client,factory,csrf,ex,art,sculpture,hub,clients=setup_clients(test_client,monkeypatch)
    async def run():
        a,b=clients
        observer=Client(Socket(),ex['id'],a.user,subscribed={'another-layout'})
        hub.clients[observer.socket]=observer
        await hub.dispatch(a,message('lock.acquire',ex,art)); token=a.socket.messages[-1]['payload']['lockToken']
        for bad in [None,{},draft(ex,xM=2),draft(ex,widthM=-1),draft(ex,wallId='missing'),draft(ex,offsetM=50),draft(ex,offsetM=None),draft(ex,widthM='1')]:
            before=len(b.socket.messages)
            await hub.dispatch(a,message('placement.preview',ex,art,placementDraft=bad))
            assert a.socket.messages[-1]['payload']['code']=='INVALID_PLACEMENT'
            assert len(b.socket.messages)==before
        await hub.dispatch(a,message('placement.preview',ex,art,placementDraft=draft(ex)))
        assert b.socket.messages[-1]['type']=='placement.preview'
        assert 'lockToken' not in str(b.socket.messages)
        with factory() as db: assert db.scalar(select(func.count()).select_from(Placement))==0
        await hub.dispatch(a,message('lock.acquire',ex,sculpture))
        floor={'mode':'floor','xM':4,'zM':4,'widthM':1,'heightM':1,'depthM':1,'rotationDeg':0}
        await hub.dispatch(a,message('placement.preview',ex,sculpture,placementDraft=floor))
        assert b.socket.messages[-1]['payload']['placementDraft']==floor
        a.preview_at.clear()
        await hub.dispatch(a,message('placement.preview',ex,sculpture,placementDraft={**floor,'wallId':'wrong'}))
        assert a.socket.messages[-1]['payload']['code']=='INVALID_PLACEMENT'
        assert observer.socket.messages==[]  # WS-04: no other-layout preview or lock events.
        # A second connection of the same user has no ownership token for cleanup.
        assert not b.owned_locks
        return token
    token=asyncio.run(run())
    headers={'X-CSRF-Token':csrf,'X-Edit-Lock':token}
    path=f"/api/layouts/{ex['layoutId']}/placements/{art}"
    saved=client.put(path,headers=headers,json={'expectedVersion':0,'placement':draft(ex)})
    assert saved.status_code==200
    r=client.put(path,headers=headers,json={'expectedVersion':0,'placement':draft(ex,offsetM=3)})
    assert r.status_code==409 and r.json()['error']['code']=='VERSION_CONFLICT'
    scene=client.get(f"/api/layouts/{ex['layoutId']}/scene").json()
    assert scene['placements'][0]==saved.json()['placement']
    assert clients[1].socket.messages[-1]['payload']['placement']==saved.json()['placement']
    from app.models import Exhibition
    with factory() as db:
        db.get(Exhibition,ex['id']).visibility='public';db.commit()
    n=len(clients[1].socket.messages)
    asyncio.run(hub.dispatch(clients[0],message('placement.preview',ex,art,placementDraft=draft(ex))))
    assert clients[0].socket.messages[-1]['payload']['code']=='FORBIDDEN'
    assert len(clients[1].socket.messages)==n


def test_lock_renew_release_expiry_and_event_dedup(test_client,monkeypatch):
    _,factory,_,ex,art,_,hub,clients=setup_clients(test_client,monkeypatch)
    async def run():
        a,b=clients
        await hub.dispatch(a,ws_event('layout.subscribe',ex['id'],{'layoutId':[]}))
        assert a.socket.messages[-1]['type']=='server.error'
        event=message('lock.acquire',ex,art)
        await hub.dispatch(a,event); first=a.socket.messages[-1]; n=len(a.socket.messages)
        await hub.dispatch(a,event); assert len(a.socket.messages)==n
        token=first['payload']['lockToken']
        await hub.dispatch(a,message('lock.renew',ex,art,lockToken=42))
        assert a.socket.messages[-1]['payload']['code']=='LOCK_INVALID'
        await hub.dispatch(a,message('lock.renew',ex,art,lockToken=token)); assert a.socket.messages[-1]['type']=='lock.renewed'
        with factory() as db:
            db.scalar(select(EditLock)).expires_at=now_utc()-timedelta(seconds=1); db.commit()
        await hub.dispatch(a,message('placement.preview',ex,art,placementDraft=draft(ex)))
        assert a.socket.messages[-1]['payload']['code']=='LOCK_EXPIRED'
        await hub.dispatch(b,message('lock.acquire',ex,art)); assert b.socket.messages[-1]['type']=='lock.granted'
        token2=b.socket.messages[-1]['payload']['lockToken']
        await hub.dispatch(b,message('lock.release',ex,art,lockToken=token2))
        assert a.socket.messages[-1]['payload']['locked'] is False
        with factory() as db: assert db.scalar(select(func.count()).select_from(EditLock))==0
    asyncio.run(run())


def test_simultaneous_lock_acquire_uses_two_sqlite_connections(test_client,monkeypatch,tmp_path):
    _,factory,_,ex,art,_,hub,clients=setup_clients(test_client,monkeypatch)
    # File-backed DB and separate transactions: StaticPool memory tests cannot prove a race.
    import sqlite3
    target=tmp_path/'race.db'
    with sqlite3.connect(target) as dst:
        connection=factory.kw['bind'].raw_connection()
        try: connection.driver_connection.backup(dst)
        finally: connection.close()
    engine=create_engine(f'sqlite:///{target}',connect_args={'check_same_thread':False,'timeout':10})
    sessions=sessionmaker(bind=engine,expire_on_commit=False)
    from importlib import import_module
    monkeypatch.setattr(import_module('app.ws.hub'),'SessionLocal',sessions)
    with sessions() as db:
        editor=User(id=str(uuid4()),email='race-editor@example.com',name='Editor',password_hash='unused');db.add(editor)
        db.add(Member(id=str(uuid4()),exhibition_id=ex['id'],user_id=editor.id,role='edit'));db.commit()
        clients[1].user=editor
    hub.clients={}  # Each requester captures its own response; no cross-thread socket sharing.
    barrier=Barrier(2)
    def acquire(c):
        barrier.wait(timeout=5)
        asyncio.run(hub.dispatch(c,message('lock.acquire',ex,art)))
        return c.socket.messages[-1]
    try:
        with ThreadPoolExecutor(max_workers=2) as pool: results=list(pool.map(acquire,clients))
        assert sorted(r['type'] for r in results)==['lock.denied','lock.granted']
        denied=next(r for r in results if r['type']=='lock.denied'); assert 'lockToken' not in denied['payload']
        with sessions() as db: assert db.scalar(select(func.count()).select_from(EditLock))==1
    finally: engine.dispose()


def test_disconnect_other_tab_and_reconnect_scene(test_client):
    client,factory=test_client;csrf=register(client,'reconnect@example.com','Owner');ex=create_exhibition(client,csrf);art=seed_artwork(factory,ex)
    url=f"/ws/exhibitions/{ex['id']}"; headers={'origin':'http://testserver'}
    with client.websocket_connect(url,headers=headers) as first:
        assert first.receive_json()['type']=='system.hello'; first.receive_json()
        first.send_json(ws_event('layout.subscribe',ex['id'],{'layoutId':ex['layoutId']}))
        first.send_json(message('lock.acquire',ex,art)); token=first.receive_json()['payload']['lockToken']
        with client.websocket_connect(url,headers=headers) as other:
            other.receive_json(); other.receive_json(); first.receive_json()
        assert first.receive_json()['type']=='presence.leave'
        with factory() as db: assert db.scalar(select(func.count()).select_from(EditLock))==1
        saved=client.put(f"/api/layouts/{ex['layoutId']}/placements/{art}",headers={'X-CSRF-Token':csrf,'X-Edit-Lock':token},json={'expectedVersion':0,'placement':draft(ex)})
        assert saved.status_code==200; assert first.receive_json()['type']=='placement.committed'
    with factory() as db: assert db.scalar(select(func.count()).select_from(EditLock))==0
    r=client.put(f"/api/layouts/{ex['layoutId']}/placements/{art}",headers={'X-CSRF-Token':csrf,'X-Edit-Lock':token},json={'expectedVersion':1,'placement':draft(ex)})
    assert r.status_code==423
    with client.websocket_connect(url,headers=headers) as reconnected:
        reconnected.receive_json();reconnected.receive_json()
        scene=client.get(f"/api/layouts/{ex['layoutId']}/scene").json();assert scene['placements'][0]==saved.json()['placement']
        reconnected.send_json(ws_event('layout.subscribe',ex['id'],{'layoutId':ex['layoutId']}))
        reconnected.send_json(message('lock.acquire',ex,art));assert reconnected.receive_json()['type']=='lock.granted'
