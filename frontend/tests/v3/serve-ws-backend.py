"""Real B FastAPI + disposable SQLite. No HTTP/WS or file transport doubles.

Only initial Asset metadata is seeded; subsequent mutations use real APIs.
The read-state mode independently reads the same SQLite DB without tokens.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory, gettempdir
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[3]
BACKEND = ROOT / 'backend'
STATE = Path(os.environ['MARU_WS_TEST_STATE']).resolve()


def test_database():
    state = json.loads(STATE.read_text(encoding='utf-8'))
    database = Path(state['databasePath']).resolve()
    if (state.get('kind') != 'maru-disposable-ws' or database.name != 'collaboration.db'
            or not database.parent.name.startswith('maru-day8-ws-')
            or not database.is_relative_to(Path(gettempdir()).resolve()) or not database.is_file()):
        raise RuntimeError('Only the disposable collaboration DB is allowed')
    os.environ['MARU_DATABASE_URL'] = state['databaseUrl']
    sys.path.insert(0, str(BACKEND))


if len(sys.argv) == 3 and sys.argv[1] in {'--seed-asset', '--read-state'}:
    test_database()
    from app.database import SessionLocal
    from app.models import Asset, Exhibition, Layout, Placement, EditLock
    from sqlalchemy import select
    with SessionLocal() as db:
        if sys.argv[1] == '--seed-asset':
            if db.get(Exhibition, sys.argv[2]) is None:
                raise RuntimeError('Create the exhibition with the real API first')
            asset_id = str(uuid4())
            db.add(Asset(id=asset_id, exhibition_id=sys.argv[2], object_key=f'not-uploaded/{uuid4()}',
                         filename='sculpture_sample.glb', mime_type='model/gltf-binary',
                         size_bytes=(ROOT / 'fixtures/sculpture_sample.glb').stat().st_size,
                         purpose='artwork', status='ready'))
            db.commit()
            print(json.dumps({'assetId': asset_id}))
        else:
            from app.api.geometry_layout import placement_dto
            layout = db.get(Layout, sys.argv[2])
            if layout is None:
                raise RuntimeError('Test layout does not exist')
            placements = db.scalars(select(Placement).where(Placement.layout_id == layout.id)).all()
            locks = db.scalars(select(EditLock).where(EditLock.layout_id == layout.id)).all()
            print(json.dumps({'layoutVersion': layout.version, 'placements': [placement_dto(p) for p in placements],
                              'rawRows': [{column.name: getattr(p, column.name) for column in Placement.__table__.columns} for p in placements],
                              'locks': [{'artworkId': lock.artwork_id, 'userId': lock.user_id} for lock in locks]}))
elif len(sys.argv) == 1:
    with TemporaryDirectory(prefix='maru-day8-ws-') as temporary:
        database = Path(temporary) / 'collaboration.db'
        database_url = f'sqlite:///{database.as_posix()}'
        os.environ.update({'MARU_DATABASE_URL': database_url, 'MARU_COOKIE_SECURE': 'false',
                           'MARU_S3_BUCKET': '', 'AWS_EC2_METADATA_DISABLED': 'true',
                           'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1'})
        subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], cwd=BACKEND, check=True)
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps({'kind': 'maru-disposable-ws', 'databasePath': str(database),
                                     'databaseUrl': database_url}), encoding='utf-8')
        sys.path.insert(0, str(BACKEND))
        import uvicorn
        try:
            uvicorn.run('app.main:app', host='127.0.0.1', port=4211, workers=1, access_log=False)
        finally:
            STATE.unlink(missing_ok=True)
else:
    raise SystemExit('Supported modes: --seed-asset EXHIBITION_ID / --read-state LAYOUT_ID')
