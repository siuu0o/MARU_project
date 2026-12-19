"""Day 12 real EC2 verification; creates only a separate private test exhibition.

Run on EC2 with the deployed env loaded, --manage-worker and --output PATH.
HTTP/WS stay on loopback. Secure cookies are forwarded explicitly by this local
probe, so this is NOT an HTTPS/browser-cookie acceptance test. S3 is real HTTPS.
Never persists credentials, cookies, presigned URLs or existing users' content.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import resource
import secrets
import sqlite3
import subprocess
import sys
import time
from urllib.parse import urlsplit, urlunsplit
from urllib.request import Request, urlopen

import httpx

from run_live_3d_placement_smoke import Probe, ROOT


def service(action):
    result = subprocess.run(['systemctl', action, 'maru-worker'], capture_output=True,
                            text=True, timeout=40)
    assert result.returncode == 0, f'worker {action} failed'


def read_run(run_id):
    url = os.environ['MARU_DATABASE_URL']
    assert url.startswith('sqlite:////')
    with sqlite3.connect('file:' + url.removeprefix('sqlite:///') + '?mode=ro', uri=True) as db:
        return db.execute('SELECT status,error_code FROM simulation_runs WHERE id=?', (run_id,)).fetchone()


def machine():
    result = dict(platform=platform.platform(), python=platform.python_version(),
                  logicalCpuCount=os.cpu_count())
    result['memoryKiB'] = int(next(line.split()[1] for line in
                                 Path('/proc/meminfo').read_text().splitlines()
                                 if line.startswith('MemTotal:')))
    token = urlopen(Request('http://169.254.169.254/latest/api/token', method='PUT',
                            headers={'X-aws-ec2-metadata-token-ttl-seconds': '60'}), timeout=3).read().decode()
    result['instanceType'] = urlopen(Request('http://169.254.169.254/latest/meta-data/instance-type',
                                            headers={'X-aws-ec2-metadata-token': token}), timeout=3).read().decode()
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--manage-worker', action='store_true', required=True)
    parser.add_argument('--source-commit', default='330e65652da9820c62281dbaff196e621ee0a5ca',
                        help='deployed commit recorded in the report')
    args = parser.parse_args()
    report = {'sourceCommit': args.source_commit,
              'verifierSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
              'transport': 'EC2 loopback HTTP/WS; real private S3 HTTPS',
              'checks': {}, 'runs': [], 'machine': machine()}
    probe = Probe('http://127.0.0.1:8000')
    worker_stopped = False
    try:
        suffix = secrets.token_hex(6)
        probe.request('POST', '/api/auth/register', 201,
                      {'email': f'day12-{suffix}@example.com',
                       'password': secrets.token_urlsafe(32), 'name': 'Day12 B verification'})
        probe.client.headers['Cookie'] = '; '.join(f'{k}={v}' for k, v in probe.client.cookies.items())
        probe.headers = {'X-CSRF-Token': probe.request('GET', '/api/auth/csrf')['csrfToken']}
        ex = probe.request('POST', '/api/exhibitions', 201,
                           {'title': f'DAY12 B 검증 {suffix}', 'description': '별도 서버 검증 전시',
                            'widthM': 12, 'depthM': 8}, probe.headers)
        probe.exhibition = ex['id']
        report['exhibitionId'] = ex['id']
        image = (ROOT / 'fixtures/artwork_sample.png').read_bytes()
        upload = probe.request('POST', '/api/assets/uploads', 201,
                               {'exhibitionId': ex['id'], 'purpose': 'artwork',
                                'filename': 'day12.png', 'mimeType': 'image/png',
                                'sizeBytes': len(image)}, probe.headers)
        with httpx.Client(timeout=30, trust_env=False) as s3_http:
            sent = s3_http.put(upload['uploadUrl'], content=image, headers=upload['requiredHeaders'])
            assert sent.status_code == 200, f'S3 upload status {sent.status_code}'
        probe.request('POST', f"/api/assets/{upload['assetId']}/complete", 200,
                      {'sizeBytes': len(image)}, probe.headers)
        art = probe.request('POST', f"/api/exhibitions/{ex['id']}/artworks", 201,
                             {'title': 'Day12 real uploaded PNG', 'kind': 'painting',
                              'assetId': upload['assetId']}, probe.headers)
        draft = dict(mode='wall', wallId=f"{ex['id']}-north", offsetM=3, centerYM=1.5,
                     side=1, widthM=1, heightM=.8, depthM=.03, rotationDeg=0)
        probe.save(ex['layoutId'], art['id'], draft, 0)
        second = probe.request('POST', f"/api/layouts/{ex['layoutId']}/duplicate", 201,
                                {'name': 'Day12 B'}, probe.headers)
        probe.save(second['id'], art['id'], {**draft, 'offsetM': 5}, 1)
        report['checks']['realPngUploadAndIndependentPlacements'] = True

        params = dict(exhibitionId=ex['id'], layoutIds=[ex['layoutId'], second['id']],
                      visitorCount=100, repetitions=10, minStaySec=30, maxStaySec=70,
                      arrivalsPerHour=60, seed=42, cellSizeM=.5)

        def submit(body):
            response = probe.request('POST', '/api/simulations/compare', 202, body, probe.headers)
            assert response['status'] == 'queued'
            return response['runId']

        def wait(run_id):
            deadline = time.monotonic() + 180
            while time.monotonic() < deadline:
                state = probe.request('GET', f'/api/simulations/{run_id}')
                if state['status'] in ('completed', 'failed'):
                    return state
                time.sleep(.5)
            raise TimeoutError('simulation did not complete in 180s')

        def artifacts(run_id):
            response = probe.request('GET', f'/api/simulations/{run_id}/results')
            stable = {}
            with httpx.Client(timeout=30, trust_env=False) as client:
                for layout in response['layouts']:
                    assert layout['metrics']['completedVisitors'] == 100
                    values = {}
                    for field in ('heatmapUrl', 'pathUrl'):
                        signed = layout[field]
                        assert signed.startswith('https://') and 'amazonaws.com' in urlsplit(signed).netloc
                        fetched = client.get(signed)
                        assert fetched.status_code == 200, f'S3 artifact status {fetched.status_code}'
                        values[field] = fetched.json()
                        unsigned = urlunsplit(urlsplit(signed)._replace(query=''))
                        assert client.get(unsigned).status_code == 403, 'artifact unexpectedly public'
                    assert len(values['pathUrl']['repeatPaths']) == 10
                    stable[layout['layoutId']] = dict(metrics=layout['metrics'], **values)
            return stable

        completed_results = []
        for layout_ids in (params['layoutIds'], list(reversed(params['layoutIds']))):
            start = time.perf_counter()
            run_id = submit({**params, 'layoutIds': layout_ids})
            state = wait(run_id)
            assert state['status'] == 'completed' and state['progress'] == 1, state
            value = artifacts(run_id)
            report['runs'].append(dict(runId=run_id, status='completed',
                                       requestThroughArtifactReadSec=round(time.perf_counter()-start, 3),
                                       params={**params, 'layoutIds': layout_ids},
                                       metrics={lid: row['metrics'] for lid, row in value.items()},
                                       artifactSha256=hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()))
            completed_results.append(value)
        assert completed_results[0] == completed_results[1]
        report['checks']['seedAndLayoutOrderInvariantOnEc2'] = True
        report['checks']['realPrivateS3ArtifactsReadable'] = True

        # Stop only this test's running job, with no unrelated queued/running jobs.
        interrupt_id = submit(params)
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if read_run(interrupt_id)[0] == 'running':
                break
            time.sleep(.02)
        else:
            raise TimeoutError('test job was not claimed')
        db_path = os.environ['MARU_DATABASE_URL'].removeprefix('sqlite:///')
        with sqlite3.connect('file:' + db_path + '?mode=ro', uri=True) as db:
            assert db.execute("SELECT count(*) FROM simulation_runs WHERE status IN ('queued','running') AND id<>?", (interrupt_id,)).fetchone()[0] == 0
        service('stop')
        worker_stopped = True
        assert read_run(interrupt_id)[0] == 'running', 'job completed before controlled stop'
        service('start')
        worker_stopped = False
        state = wait(interrupt_id)
        assert state['status'] == 'failed' and state['errorCode'] == 'WORKER_INTERRUPTED', state
        probe.request('GET', f'/api/simulations/{interrupt_id}/results', 409)
        report['checks']['realServiceRestartRecoversInterruptedJob'] = True
        retry_id = submit({**params, 'visitorCount': 2, 'repetitions': 1})
        assert wait(retry_id)['status'] == 'completed'
        report['checks']['newJobSucceedsAfterRecovery'] = True
        report['interruptedRunId'], report['retryRunId'] = interrupt_id, retry_id

        bench = subprocess.run([sys.executable, 'tools/benchmark_simulation.py'], cwd=ROOT/'backend',
                               capture_output=True, text=True, timeout=180,
                               env={**os.environ, 'PYTHONPATH': str(ROOT/'backend')})
        assert bench.returncode == 0, 'EC2 engine benchmark failed'
        report['engineBenchmark'] = json.loads(bench.stdout)
        report['maxVerifierRssKiB'] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        report['httpOperations'] = [{k: row[k] for k in ('method', 'path', 'status', 'contractValidated')}
                                    for row in probe.exchanges]
        report['status'] = 'passed'
    except Exception as exc:
        # No response bodies, auth headers or signed URLs in exception output.
        report['status'] = 'failed'
        report['failureType'] = type(exc).__name__
        raise RuntimeError(f"Day12 verification failed: {type(exc).__name__}; see safe report") from None
    finally:
        if worker_stopped:
            service('start')
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2))
        args.output.chmod(0o600)
        probe.client.close()
    print(json.dumps({'status': report['status'], 'checks': report['checks'],
                      'engineElapsedSec': report['engineBenchmark']['elapsedSec']}))


if __name__ == '__main__':
    main()
