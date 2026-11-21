"""Validate selected real 3D HTTP captures, token-order and byte evidence."""
import json
from pathlib import Path
import re
import yaml
from jsonschema import Draft202012Validator, FormatChecker

FRONTEND = Path(__file__).resolve().parents[1]
PACKAGE = FRONTEND.parent / '.team-reference/MARU_v3_team_contract'
API = yaml.safe_load((PACKAGE / 'contracts/openapi.yaml').read_text(encoding='utf-8'))
DOMAIN = json.loads((PACKAGE / 'contracts/domain.schema.json').read_text(encoding='utf-8'))


def local_refs(value):
    if isinstance(value, dict):
        return {key: (child.replace('./domain.schema.json#/', '#/') if key == '$ref' else local_refs(child))
                for key, child in value.items()}
    if isinstance(value, list):
        return [local_refs(child) for child in value]
    return value


def validate(schema, value):
    Draft202012Validator({**local_refs(schema), '$defs': DOMAIN['$defs']}, format_checker=FormatChecker()).validate(value)


captures = sorted((FRONTEND / 'docs/test-results/day8-3d-artifacts').glob('*/*-evidence.json'))
assert len(captures) == 4, 'Run the complete npm run test:e2e:3d:server suite first'
count = 0
for capture in captures:
    evidence = json.loads(capture.read_text(encoding='utf-8'))
    assert evidence['errors'] == [] and evidence['writes']
    assert evidence['source']['sourceChanges'] == '', 'Commit tested product source changes before final evidence'
    for write in evidence['writes']:
        assert write['lockMatched'] and write['csrfPresent'] and write['grantBeforeRequest']
    for asset in evidence['assets']:
        assert asset['status'] == 200 and asset['fixtureBytesMatch']
    if capture.name == 'roundtrip-evidence.json':
        assert {'image/png', 'model/gltf-binary'} <= {a['mime'] for a in evidence['assets']}
    for exchange in evidence['exchanges']:
        path = next(path for path in API['paths'] if re.fullmatch(
            re.sub(r'\{[^}]+\}', '[^/]+', re.escape(path).replace(r'\{', '{').replace(r'\}', '}')), exchange['path']))
        operation = API['paths'][path][exchange['method'].lower()]
        body = operation.get('requestBody', {}).get('content', {}).get('application/json', {}).get('schema')
        if body:
            validate(body, exchange['body'])
        validate(operation['responses'][str(exchange['status'])]['content']['application/json']['schema'], exchange['response'])
        count += 1
print(f'PASS: {count} real HTTP exchanges / 4 3D scenarios; contract, grant-before-PUT, token/header and local asset bytes')
