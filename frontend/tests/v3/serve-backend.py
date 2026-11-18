"""Run the unchanged B application against a disposable migrated database."""
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

BACKEND = Path(__file__).resolve().parents[3] / 'backend'

with TemporaryDirectory(prefix='maru-auth-regression-') as temporary:
    os.environ.update({
        'MARU_DATABASE_URL': f'sqlite:///{(Path(temporary) / "auth.db").as_posix()}',
        'MARU_COOKIE_SECURE': 'false',
        'MARU_S3_BUCKET': '',
        'AWS_EC2_METADATA_DISABLED': 'true',
        'PYTHONUTF8': '1',
        'PYTHONDONTWRITEBYTECODE': '1',
    })
    subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], cwd=BACKEND, check=True)
    sys.path.insert(0, str(BACKEND))
    import uvicorn
    uvicorn.run('app.main:app', host='127.0.0.1', port=4181, workers=1)
