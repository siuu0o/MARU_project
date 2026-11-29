"""Run the unchanged B application against a disposable migrated database."""
import os
from pathlib import Path
import subprocess
import sys
import runpy
import secrets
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
    if os.getenv('MARU_TEST_STORAGE') == 'local':
        store = runpy.run_path(str(Path(__file__).with_name('local-object-store.py')))['start_store']()
        # Ephemeral test values, never real AWS credentials. No remote AWS calls.
        os.environ.update({
            'MARU_S3_BUCKET': 'maru-integration-only',
            'AWS_ACCESS_KEY_ID': secrets.token_hex(12),
            'AWS_SECRET_ACCESS_KEY': secrets.token_hex(24),
            'AWS_ENDPOINT_URL_S3': f'http://127.0.0.1:{store.server_port}',
        })
    subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], cwd=BACKEND, check=True)
    sys.path.insert(0, str(BACKEND))
    import uvicorn
    worker = None
    try:
        if os.getenv('MARU_TEST_WORKER') == '1':
            worker = subprocess.Popen([sys.executable, '-m', 'app.simulation.worker'], cwd=BACKEND, env=os.environ.copy())
        uvicorn.run('app.main:app', host='127.0.0.1', port=int(os.getenv('MARU_TEST_API_PORT', '4181')), workers=1)
    finally:
        if worker:
            worker.terminate()
            try:
                worker.wait(timeout=10)
            except subprocess.TimeoutExpired:
                worker.kill()
                worker.wait()
