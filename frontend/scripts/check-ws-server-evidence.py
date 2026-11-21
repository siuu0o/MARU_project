"""Validate genuine two-context HTTP/WS/UI/DB evidence; optionally export it."""
import json
from pathlib import Path
import re
import shutil
import sys
import yaml
from jsonschema import Draft202012Validator, FormatChecker

FRONTEND = Path(__file__).resolve().parents[1]
PACKAGE = FRONTEND.parent / '.team-reference/MARU_v3_team_contract'
API = yaml.safe_load((PACKAGE / 'contracts/openapi.yaml').read_text(encoding='utf-8'))
DOMAIN = json.loads((PACKAGE / 'contracts/domain.schema.json').read_text(encoding='utf-8'))
captures = sorted((FRONTEND / 'docs/test-results/day8-ws-artifacts').glob('*/*-evidence.json'))
cross = '--cross-editor' in sys.argv
captures = [path for path in captures if (path.name == 'cross-editor-evidence.json') == cross]
assert len(captures) == (1 if cross else 3), 'Run test:e2e:integration or the three existing WS regression tests first'
target = FRONTEND / 'docs/test-results' / ('day8-cross' if cross else 'day8-ws')


def local_refs(value):
    if isinstance(value, dict):
        return {key: (child.replace('./domain.schema.json#/', '#/') if key == '$ref' else local_refs(child)) for key, child in value.items()}
    if isinstance(value, list):
        return [local_refs(child) for child in value]
    return value


def validate(schema, value):
    Draft202012Validator({**local_refs(schema), '$defs': DOMAIN['$defs']}, format_checker=FormatChecker()).validate(value)


http = frames = raw_rows = writes = 0
for path in captures:
    evidence = json.loads(path.read_text(encoding='utf-8'))
    assert evidence['source']['sourceChanges'] == ''
    assert evidence['differentBrowserContexts'] and evidence['distinctUserIds'] and evidence['twoPhysicalDevices'] is False
    assert evidence['participation']['acceptanceStatus'] == 200
    assert evidence['participation']['users']['A'] != evidence['participation']['users']['B']
    serialized = json.dumps(evidence)
    assert not any(secret in serialized for secret in ['lockToken', 'csrfToken', 'maru_session', 'X-Amz-', 'inviteToken'])
    for actor in evidence['actors']:
        assert actor['errors'] == []
        assert any(f['direction'] == 'received' and f['type'] == 'system.hello' and f['payload']['protocolVersion'] == 'v3.0' for f in actor['frames'])
        assert any(f['direction'] == 'sent' and f['type'] == 'layout.subscribe' and f['payload']['layoutId'] == evidence['participation']['layoutId'] for f in actor['frames'])
        for frame in actor['frames']:
            assert frame['direction'] in {'sent', 'received'} and frame['connection'] >= 1
            if frame['direction'] == 'received' and frame['type'] in {'lock.changed', 'placement.preview', 'placement.committed'}:
                assert 'tokenPresent' not in frame['payload'], 'A token must not be broadcast'
            if frame['direction'] == 'received' and frame['type'] == 'placement.preview':
                validate({'$ref': '#/$defs/PlacementDraft'}, frame['payload']['placementDraft'])
            if frame['direction'] == 'received' and frame['type'] == 'placement.committed' and frame['payload']['placement'] is not None:
                validate({'$ref': '#/$defs/Placement'}, frame['payload']['placement'])
            frames += 1
        for write in actor['writes']:
            assert write['grantBeforeRequest'] and write['tokenMatched'] and write['csrfPresent']
            writes += 1
        for snapshot in actor['database']:
            state = snapshot['state']
            for raw in state['rawRows']:
                placement = next(p for p in state['placements'] if p['artworkId'] == raw['artwork_id'])
                assert placement['xM'] == raw['x_m'] and placement['zM'] == raw['z_m'] and placement['version'] == raw['version']
                raw_rows += 1
        for exchange in actor['exchanges']:
            route = next(route for route in API['paths'] if re.fullmatch(re.sub(r'\{[^}]+\}', '[^/]+', re.escape(route).replace(r'\{', '{').replace(r'\}', '}')), exchange['path']))
            operation = API['paths'][route][exchange['method'].lower()]
            body = operation.get('requestBody', {}).get('content', {}).get('application/json', {}).get('schema')
            if body:
                validate(body, exchange['body'])
            validate(operation['responses'][str(exchange['status'])]['content']['application/json']['schema'], exchange['response'])
            http += 1
    if '--export' in sys.argv:
        target.mkdir(parents=True, exist_ok=True)
        (target / path.name).write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

if '--export' in sys.argv:
    names = ['cross-preview.png', 'cross-restored.png'] if cross else ['b-receives-preview.png', 'a-receives-b-commit.png', 'b-reconnected-latest.png', 'real-ui-conflict-recovered.png']
    for name in names:
        matches = list((FRONTEND / 'docs/test-results/day8-ws-artifacts').glob(f'*/{name}'))
        assert len(matches) == 1, name
        shutil.copyfile(matches[0], target / name)

print(f'PASS: {len(captures)} scenarios / {http} real HTTP exchanges / {frames} native WS frames / {writes} token-checked writes / {raw_rows} raw DB row checks')
