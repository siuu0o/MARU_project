"""File SQLite queue/process and artifact failures, without AWS resources."""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys
from threading import Barrier
from types import SimpleNamespace

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app import database
from app.models import Base, Exhibition, Layout, SimulationResult, SimulationRun, User
from app.simulation import worker
from app.simulation.engine import ENGINE_VERSION
from test_simulation import sample_input

PARAMS = dict(visitorCount=2, repetitions=1, minStaySec=1, maxStaySec=2,
              arrivalsPerHour=60, seed=42, cellSizeM=.5)


@pytest.fixture
def queue(tmp_path, monkeypatch):
    path = tmp_path / 'worker.db'
    monkeypatch.setattr(database, 'get_settings', lambda: SimpleNamespace(database_url=f'sqlite:///{path}'))
    engine = database._make_engine()
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False, autoflush=False)
    monkeypatch.setattr(worker, 'SessionLocal', factory)
    monkeypatch.setattr(worker, 'get_settings', lambda: SimpleNamespace(s3_bucket=None))
    with factory() as db:
        db.add(User(id='owner', email='worker@example.com', name='Owner', password_hash='test-only'))
        db.flush()
        db.add(Exhibition(id='e', owner_id='owner', title='Worker', width_m=8, depth_m=8))
        db.flush()
        db.add_all([Layout(id=lid, exhibition_id='e', name=lid) for lid in ('A', 'B')])
        db.commit()
    yield factory, path
    engine.dispose()


def enqueue(factory, run_id='run', status='queued'):
    with factory() as db:
        db.add(SimulationRun(id=run_id, exhibition_id='e', requested_by='owner',
                             input_snapshot_json=json.dumps(sample_input()),
                             params_json=json.dumps(PARAMS), engine_version=ENGINE_VERSION,
                             status=status))
        db.commit()


def test_file_sqlite_claim_has_one_winner(queue):
    factory, _ = queue
    enqueue(factory)
    barrier = Barrier(2)

    def contender(_):
        with factory() as db:
            barrier.wait(timeout=5)
            return worker._claim(db)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(contender, range(2)))
    assert results.count('run') == 1 and results.count(None) == 1
    with factory() as db:
        assert db.get(SimulationRun, 'run').status == 'running'


def test_separate_python_process_claims_and_persists_results(queue):
    factory, path = queue
    enqueue(factory)
    # The child imports a fresh app/session factory and reads the same WAL DB.
    backend = Path(__file__).resolve().parents[1]
    code = '''from app.simulation.worker import _claim, execute_run
from app.database import SessionLocal
with SessionLocal() as db:
    run_id = _claim(db)
assert run_id == 'run'
execute_run(run_id)
'''
    env = {**os.environ, 'MARU_DATABASE_URL': f'sqlite:///{path}',
           'MARU_S3_BUCKET': '', 'AWS_EC2_METADATA_DISABLED': 'true',
           'PYTHONPATH': str(backend), 'MARU_LOG_DIR': ''}
    completed = subprocess.run([sys.executable, '-c', code], cwd=backend,
                               env=env, capture_output=True, text=True, timeout=30)
    assert completed.returncode == 0, completed.stdout + completed.stderr
    with factory() as db:
        run = db.get(SimulationRun, 'run')
        assert run.status == 'completed' and run.progress == 1 and run.finished_at
        rows = db.scalars(select(SimulationResult).where(SimulationResult.run_id == 'run')).all()
        assert {row.layout_id for row in rows} == {'A', 'B'}
        for row in rows:
            assert json.loads(row.metrics_json)['completedVisitors'] == 2
            repeat_paths = json.loads(row.path_json)['repeatPaths']
            assert len(repeat_paths) == PARAMS['repetitions']
            assert repeat_paths[0]['samplePaths']
            assert json.loads(row.heatmap_json)['counts']


def test_restart_recovery_only_fails_running_jobs(queue):
    factory, _ = queue
    for run_id, status in [('queued', 'queued'), ('running', 'running'),
                           ('completed', 'completed'), ('failed', 'failed')]:
        enqueue(factory, run_id, status)
    worker.recover_interrupted()
    worker.recover_interrupted()  # Recovery is idempotent.
    with factory() as db:
        assert db.get(SimulationRun, 'queued').status == 'queued'
        assert db.get(SimulationRun, 'completed').status == 'completed'
        assert db.get(SimulationRun, 'failed').status == 'failed'
        interrupted = db.get(SimulationRun, 'running')
        assert interrupted.status == 'failed'
        assert interrupted.error_code == 'WORKER_INTERRUPTED'
        assert interrupted.finished_at


@pytest.mark.parametrize('fail_on_put', [None, 3])
def test_private_artifact_writes_and_atomic_completion(queue, monkeypatch, fail_on_put):
    factory, _ = queue
    enqueue(factory, status='running')
    writes = []

    class S3:
        def put_object(self, **kwargs):
            writes.append(kwargs)
            if len(writes) == fail_on_put:
                raise OSError('S3 unavailable')

    monkeypatch.setattr(worker, 'get_settings', lambda: SimpleNamespace(s3_bucket='private-test'))
    monkeypatch.setattr(worker, '_s3', lambda: S3())
    worker.execute_run('run')
    with factory() as db:
        run = db.get(SimulationRun, 'run')
        rows = db.scalars(select(SimulationResult)).all()
        if fail_on_put:
            assert run.status == 'failed' and run.error_code == 'SIMULATION_FAILED'
            assert rows == []  # Partial A results must not be committed.
        else:
            assert run.status == 'completed' and run.progress == 1
            assert len(rows) == 2 and len(writes) == 6   # heatmap, paths, replay (ADR-0007) per layout
            assert {r.heatmap_s3_key for r in rows} == {
                'simulations/run/A/heatmap.json', 'simulations/run/B/heatmap.json'}
            assert {r.path_s3_key for r in rows} == {
                'simulations/run/A/paths.json', 'simulations/run/B/paths.json'}
    for write in writes:
        assert write['Bucket'] == 'private-test'
        assert write['ContentType'] == 'application/json' and 'ACL' not in write
        assert isinstance(json.loads(write['Body']), dict)


def test_progress_commits_are_throttled_and_completion_waits_for_artifacts(queue, monkeypatch):
    factory, _ = queue
    enqueue(factory, status='running')
    clock = [0.0]
    observed = []
    monkeypatch.setattr(worker.time, 'monotonic', lambda: clock[0])

    def calculate(snapshot, params, progress, **_options):
        for stamp, done in [(0, 1), (1, 2), (2.1, 3), (2.2, 4)]:
            clock[0] = stamp
            progress('A', done, 4)
            with factory() as db:
                row = db.get(SimulationRun, 'run')
                observed.append((row.status, row.progress))
        return {}

    monkeypatch.setattr(worker, 'run_comparison', calculate)
    worker.execute_run('run')
    assert observed == [('running', .25), ('running', .25),
                        ('running', .75), ('running', .99)]
    with factory() as db:
        assert db.get(SimulationRun, 'run').status == 'completed'
        assert db.get(SimulationRun, 'run').progress == 1


class RecordingS3:
    """Records puts/deletes; optional failure on the Nth put or on every delete."""
    def __init__(self, fail_on_put=None, deny_delete=False, existing=()):
        self.puts, self.deletes, self.listed = [], [], []
        self.fail_on_put, self.deny_delete, self.existing = fail_on_put, deny_delete, list(existing)

    def put_object(self, **kwargs):
        self.puts.append(kwargs['Key'])
        if len(self.puts) == self.fail_on_put:
            raise OSError('S3 unavailable')

    def delete_object(self, Bucket, Key):
        if self.deny_delete:
            from botocore.exceptions import ClientError
            raise ClientError({'Error': {'Code': 'AccessDenied'}}, 'DeleteObject')
        self.deletes.append(Key)

    def list_objects_v2(self, Bucket, Prefix):
        self.listed.append(Prefix)
        return {'Contents': [{'Key': k} for k in self.existing if k.startswith(Prefix)]}


def test_failed_upload_removes_only_objects_this_attempt_uploaded(queue, monkeypatch):
    factory, _ = queue
    enqueue(factory, status='running')
    s3 = RecordingS3(fail_on_put=3)
    monkeypatch.setattr(worker, 'get_settings', lambda: SimpleNamespace(s3_bucket='private-test'))
    monkeypatch.setattr(worker, '_s3', lambda: s3)
    worker.execute_run('run')
    assert s3.deletes == ['simulations/run/A/heatmap.json', 'simulations/run/A/paths.json']
    with factory() as db:
        assert db.get(SimulationRun, 'run').error_code == 'SIMULATION_FAILED'
        assert db.scalars(select(SimulationResult)).all() == []


def test_cleanup_denied_still_marks_run_failed(queue, monkeypatch, caplog):
    factory, _ = queue
    enqueue(factory, status='running')
    monkeypatch.setattr(worker, 'get_settings', lambda: SimpleNamespace(s3_bucket='private-test'))
    s3 = RecordingS3(fail_on_put=3, deny_delete=True)
    monkeypatch.setattr(worker, '_s3', lambda: s3)
    worker.execute_run('run')
    with factory() as db:
        assert db.get(SimulationRun, 'run').status == 'failed'
    assert any(getattr(r, 'errorCode', None) == 'AccessDenied' for r in caplog.records)


def test_interrupted_runs_have_their_prefix_cleaned_on_recovery(queue, monkeypatch):
    factory, _ = queue
    enqueue(factory, 'running', 'running'); enqueue(factory, 'done', 'completed')
    s3 = RecordingS3(existing=['simulations/running/A/heatmap.json', 'simulations/done/A/heatmap.json'])
    monkeypatch.setattr(worker, 'get_settings', lambda: SimpleNamespace(s3_bucket='private-test'))
    monkeypatch.setattr(worker, '_s3', lambda: s3)
    worker.recover_interrupted()
    assert s3.listed == ['simulations/running/'] and s3.deletes == ['simulations/running/A/heatmap.json']
    with factory() as db:
        assert db.get(SimulationRun, 'running').error_code == 'WORKER_INTERRUPTED'
