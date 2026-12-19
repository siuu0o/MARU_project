"""Unchanged B FastAPI + disposable SQLite for 2D-only integration.

Only ready asset metadata is seeded; no upload, S3, HTTP or WS responses are
mocked. Artwork registration and all placement writes go through real APIs.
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
STATE = Path(os.environ['MARU_2D_TEST_STATE']).resolve()


def seed_assets(exhibition_id):
    state = json.loads(STATE.read_text(encoding='utf-8'))
    database = Path(state['databasePath']).resolve()
    # Never accept an operator's production database or a .env database URL.
    if (state.get('kind') != 'maru-disposable-2d' or database.name != 'day8-2d.db'
            or not database.parent.name.startswith('maru-day8-2d-')
            or not database.is_relative_to(Path(gettempdir()).resolve())
            or not database.is_file()):
        raise RuntimeError('A disposable Day 8 test database is required')
    os.environ['MARU_DATABASE_URL'] = state['databaseUrl']
    sys.path.insert(0, str(BACKEND))
    from app.database import SessionLocal
    from app.models import Asset, Exhibition
    result = []
    with SessionLocal() as db:
        if db.get(Exhibition, exhibition_id) is None:
            raise RuntimeError('Create the test exhibition through the real API first')
        for filename, mime in [('artwork_sample.png', 'image/png'), ('sculpture_sample.glb', 'model/gltf-binary')]:
            asset_id = str(uuid4())
            asset = Asset(id=asset_id, exhibition_id=exhibition_id,
                          object_key=f'test-only-not-uploaded/{uuid4()}', filename=filename,
                          mime_type=mime, size_bytes=(ROOT / 'fixtures' / filename).stat().st_size,
                          purpose='artwork', status='ready')
            db.add(asset)
            result.append(asset_id)
        db.commit()
    print(json.dumps(result))


if len(sys.argv) == 3 and sys.argv[1] == '--seed-assets':
    seed_assets(sys.argv[2])
elif len(sys.argv) == 1:
    with TemporaryDirectory(prefix='maru-day8-2d-') as temporary:
        database = Path(temporary) / 'day8-2d.db'
        database_url = f'sqlite:///{database.as_posix()}'
        os.environ.update({
            'MARU_DATABASE_URL': database_url, 'MARU_COOKIE_SECURE': 'false',
            'MARU_S3_BUCKET': '', 'AWS_EC2_METADATA_DISABLED': 'true',
            'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1',
        })
        subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], cwd=BACKEND, check=True)
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps({'kind': 'maru-disposable-2d', 'databasePath': str(database),
                                     'databaseUrl': database_url}), encoding='utf-8')
        sys.path.insert(0, str(BACKEND))
        import uvicorn
        try:
            # Same port setting as the other disposable test backends, so a local preview on 4181 can keep running.
            uvicorn.run('app.main:app', host='127.0.0.1', port=int(os.environ.get('MARU_TEST_API_PORT', '4181')), workers=1, access_log=False)
        finally:
            STATE.unlink(missing_ok=True)
else:
    raise SystemExit('Supported mode: --seed-assets EXHIBITION_ID')
