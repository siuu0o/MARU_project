"""Run unchanged B FastAPI + migrated temporary DB + loopback asset transport.

No REST/WS/auth dependency overrides. Local bytes are real; AWS IAM/signatures
are not tested. All assets go through the real upload/complete/artwork APIs.
"""
import os
from pathlib import Path
import runpy
import secrets
import subprocess
import sys
from tempfile import TemporaryDirectory

BACKEND = Path(__file__).resolve().parents[3] / 'backend'

with TemporaryDirectory(prefix='maru-day8-3d-') as temporary:
    store = runpy.run_path(str(Path(__file__).with_name('local-3d-object-store.py')))['start_store']()
    os.environ.update({
        'MARU_DATABASE_URL': f'sqlite:///{(Path(temporary) / "day8-3d.db").as_posix()}',
        'MARU_COOKIE_SECURE': 'false', 'MARU_S3_BUCKET': 'maru-3d-test',
        'AWS_EC2_METADATA_DISABLED': 'true', 'AWS_REGION': 'ap-northeast-2',
        # Random disposable test values; no real AWS credentials or AWS calls.
        'AWS_ACCESS_KEY_ID': secrets.token_hex(12),
        'AWS_SECRET_ACCESS_KEY': secrets.token_hex(24),
        'AWS_ENDPOINT_URL_S3': f'http://127.0.0.1:{store.server_port}',
        'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1',
    })
    subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], cwd=BACKEND, check=True)
    sys.path.insert(0, str(BACKEND))
    import uvicorn
    try:
        uvicorn.run('app.main:app', host='127.0.0.1', port=4191, workers=1, access_log=False)
    finally:
        store.shutdown()
        store.server_close()
