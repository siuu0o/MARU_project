"""Validate captured browser requests/responses against the original OpenAPI + Schema."""
from pathlib import Path
import json
import re
import yaml
from jsonschema import Draft202012Validator

FRONTEND = Path(__file__).resolve().parents[1]
package = FRONTEND.parent / '.team-reference/MARU_v3_team_contract'
api = yaml.safe_load((package / 'contracts/openapi.yaml').read_text(encoding='utf-8'))
domain = json.loads((package / 'contracts/domain.schema.json').read_text(encoding='utf-8'))

def local_refs(value):
    if isinstance(value, dict):
        return {k: (v.replace('./domain.schema.json#/', '#/') if k == '$ref' else local_refs(v)) for k, v in value.items()}
    if isinstance(value, list):
        return [local_refs(v) for v in value]
    return value

def validate(schema, value):
    Draft202012Validator({**local_refs(schema), '$defs': domain['$defs']}).validate(value)

count = 0
captures = sorted((FRONTEND / 'docs/test-results').glob('contract-*-traffic.json'))
assert captures, 'Run npm run test:e2e before checking browser contracts'
for capture in captures:
    for request in json.loads(capture.read_text(encoding='utf-8')):
        path = next(p for p in api['paths'] if re.fullmatch(re.sub(r'\{[^}]+\}', '[^/]+', re.escape(p).replace(r'\{', '{').replace(r'\}', '}')), request['path']))
        op = api['paths'][path][request['method'].lower()]
        body = op.get('requestBody', {}).get('content', {}).get('application/json', {}).get('schema')
        if body:
            validate(body, request['body'])
        response = op['responses'][str(request['status'])].get('content', {}).get('application/json', {}).get('schema')
        if response:
            validate(response, request['response'])
        count += 1
print(f'PASS: {count} captured REST exchanges validated against unchanged v3 contract ({len(captures)} scenarios)')
