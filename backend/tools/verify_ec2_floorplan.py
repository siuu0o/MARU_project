"""AT-13 on EC2: real private S3 floorplan upload -> analyze -> human-approved geometry PUT.

Runs on EC2 loopback with the existing contract-validating Probe. Creates one dedicated
private verification exhibition/account. Never prints cookies, CSRF, passwords or signed URLs.
"""
import json, secrets, sys, time
from uuid import uuid4
from urllib.parse import urlsplit
import httpx
from run_live_3d_placement_smoke import Probe, ROOT

report = {'transport': 'EC2 loopback HTTP; real private S3 HTTPS', 'checks': {}}
probe = Probe('http://127.0.0.1:8000')
suffix = secrets.token_hex(6)
probe.request('POST', '/api/auth/register', 201, {'email': f'day12int-{suffix}@example.com',
              'password': secrets.token_urlsafe(32), 'name': 'Day12 integration B verification'})
probe.client.headers['Cookie'] = '; '.join(f'{k}={v}' for k, v in probe.client.cookies.items())
h = {'X-CSRF-Token': probe.request('GET', '/api/auth/csrf')['csrfToken']}
ex = probe.request('POST', '/api/exhibitions', 201, {'title': f'DAY12 통합 도면 검증 {suffix}',
                   'description': 'B 실제 S3 도면 분석 검증', 'widthM': 12, 'depthM': 8}, h)
report['exhibitionId'] = ex['id']
image = (ROOT / 'fixtures/floorplan_orthogonal.png').read_bytes()
up = probe.request('POST', '/api/assets/uploads', 201, {'exhibitionId': ex['id'], 'purpose': 'floorplan',
                   'filename': 'floorplan.png', 'mimeType': 'image/png', 'sizeBytes': len(image)}, h)
assert 'amazonaws.com' in urlsplit(up['uploadUrl']).netloc and up['uploadUrl'].startswith('https://')
with httpx.Client(timeout=30, trust_env=False) as s3:
    sent = s3.put(up['uploadUrl'], content=image, headers=up['requiredHeaders'])
    assert sent.status_code == 200, sent.status_code
probe.request('POST', f"/api/assets/{up['assetId']}/complete", 200, {'sizeBytes': len(image)}, h)
report['checks']['realS3FloorplanUpload'] = True
body = {'assetId': up['assetId'], 'widthM': 12, 'depthM': 8,
        'imageBoundsPx': {'x': 0, 'y': 0, 'width': 1200, 'height': 800}}
t = time.perf_counter()
result = probe.request('POST', f"/api/exhibitions/{ex['id']}/floorplans/analyze", 200, body, h)
report['analyzeSec'] = round(time.perf_counter() - t, 3)
cands = result['wallCandidates']
assert len(cands) >= 5 and all(c['source'] == 'detected' and 0 <= c['confidence'] <= 1 for c in cands)
report['candidateCount'] = len(cands); report['warnings'] = result['warnings']
geometry = probe.request('GET', f"/api/exhibitions/{ex['id']}/geometry")
assert geometry['geometryVersion'] == 1 and len(geometry['walls']) == 4
report['checks']['analyzeDoesNotPersist'] = True
c = next(c for c in cands if c['p1']['zM'] == c['p2']['zM'] and .5 < c['p1']['zM'] < 7.5
         and abs(c['p2']['xM'] - c['p1']['xM']) >= .5)
wall = {'id': str(uuid4()), 'p1': {**c['p1'], 'zM': c['p1']['zM'] + .1}, 'p2': {**c['p2'], 'zM': c['p2']['zM'] + .1},
        'heightM': 3, 'thicknessM': .12, 'isBoundary': False, 'frontSign': 1}
report['approvedInternalCandidate'] = {'p1': wall['p1'], 'p2': wall['p2'], 'correctionM': .1}
probe.request('PUT', f"/api/exhibitions/{ex['id']}/geometry", 200, {'expectedVersion': 1, 'widthM': 12, 'depthM': 8,
              'walls': [*geometry['walls'], wall], 'doors': geometry['doors']}, h)
stored = probe.request('GET', f"/api/exhibitions/{ex['id']}/geometry")
assert stored['geometryVersion'] == 2 and len(stored['walls']) == 5
assert next(w for w in stored['walls'] if w['id'] == wall['id']) == wall
report['checks']['approvedGeometryStored'] = True
probe.request('POST', f"/api/exhibitions/{ex['id']}/floorplans/analyze", 200, body, h)
assert probe.request('GET', f"/api/exhibitions/{ex['id']}/geometry") == stored
report['checks']['reanalyzeKeepsApprovedGeometry'] = True
report['httpExchanges'] = [{k: e[k] for k in ('method', 'path', 'status', 'contractValidated')} for e in probe.exchanges]
print(json.dumps(report, ensure_ascii=False, indent=1))
