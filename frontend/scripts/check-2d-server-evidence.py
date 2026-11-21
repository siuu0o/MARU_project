"""Check real 2D HTTP captures against the unchanged extracted v3 contract."""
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


captures = sorted((FRONTEND / 'docs/test-results/day8-2d-artifacts').glob('*/*-evidence.json'))
assert len(captures) == 2, 'Run npm run test:e2e:2d:server first; both scenarios must pass'
count = 0
for capture in captures:
    evidence = json.loads(capture.read_text(encoding='utf-8'))
    assert evidence['errors'] == []
    assert evidence['writes']
    for write in evidence['writes']:
        assert write['lockMatched'] and write['csrfPresent'] and write['grantBeforeRequest']
    for exchange in evidence['exchanges']:
        path = next(path for path in API['paths'] if re.fullmatch(
            re.sub(r'\{[^}]+\}', '[^/]+', re.escape(path).replace(r'\{', '{').replace(r'\}', '}')), exchange['path']))
        operation = API['paths'][path][exchange['method'].lower()]
        body = operation.get('requestBody', {}).get('content', {}).get('application/json', {}).get('schema')
        if body:
            validate(body, exchange['body'])
        response = operation['responses'][str(exchange['status'])]['content']['application/json']['schema']
        validate(response, exchange['response'])
        count += 1
print(f'PASS: {count} real HTTP exchanges / {len(captures)} 2D scenarios; request/response schema and lock-before-PUT evidence')
