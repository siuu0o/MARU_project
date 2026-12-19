#!/usr/bin/env python3
"""Static MARU v3 contract checks. Run from package root or any directory."""
from __future__ import annotations
import json
from pathlib import Path
import re
import struct
import sys

try:
    import jsonschema
    import yaml
except ImportError:
    raise SystemExit('Install requirements-contract.txt: python -m pip install -r requirements-contract.txt')

ROOT = Path(__file__).resolve().parents[1]
CONTRACTS = ROOT / 'contracts'
FIXTURES = ROOT / 'fixtures'
schema = json.loads((CONTRACTS / 'domain.schema.json').read_text(encoding='utf-8'))
jsonschema.Draft202012Validator.check_schema(schema)
validator = jsonschema.Draft202012Validator(schema)
for name in ('scene.json', 'scene_B.json'):
    validator.validate(json.loads((FIXTURES / name).read_text(encoding='utf-8')))
sim_schema = {'$ref': '#/$defs/SimulationCompareRequest', '$defs': schema['$defs']}
jsonschema.Draft202012Validator(sim_schema).validate(json.loads((FIXTURES/'simulation_request.json').read_text(encoding='utf-8')))

openapi = yaml.safe_load((CONTRACTS/'openapi.yaml').read_text(encoding='utf-8'))
assert openapi['openapi'].startswith('3.1.')
methods = {'get', 'post', 'patch', 'put', 'delete', 'head', 'options'}
ops, IDs = [], set()
refs = []
def walk(data):
    if isinstance(data, dict):
        if '$ref' in data:
            refs.append(data['$ref'])
        for v in data.values(): walk(v)
    elif isinstance(data, list):
        for v in data: walk(v)
walk(openapi)
for path, definitions in openapi['paths'].items():
    assert path.startswith('/api/'), f'Unprefixed API: {path}'
    for method, op in definitions.items():
        assert method in methods, f'Invalid method {method}'
        assert op['operationId'] not in IDs, f'Duplicate operationId: {op["operationId"]}'
        IDs.add(op['operationId'])
        mentioned = set(re.findall(r'\{(\w+)\}', path))
        declared = {x['name'] for x in op.get('parameters', []) if x['in'] == 'path'}
        assert mentioned == declared, f'Path parameter mismatch: {method} {path}'
        assert op.get('responses'), f'Missing response {method} {path}'
        ops.append((method.upper(), path))
for ref in refs:
    if ref.startswith('./domain.schema.json#/$defs/'):
        name = ref.split('/')[-1]
        assert name in schema['$defs'], f'Missing domain type {name}'
    elif ref.startswith('#/components/schemas/'):
        name=ref.split('/')[-1]
        assert name in openapi['components']['schemas'], f'Missing local schema {name}'
    else:
        raise AssertionError(f'Unknown/open external ref: {ref}')

img = (FIXTURES/'floorplan_orthogonal.png').read_bytes()
assert img[:8] == b'\x89PNG\r\n\x1a\n'
model = (FIXTURES/'sculpture_sample.glb').read_bytes()
assert model[:4] == b'glTF' and struct.unpack('<I', model[8:12])[0] == len(model)

assert ('PUT', '/api/layouts/{id}/placements/{artworkId}') in ops
assert ('GET', '/api/layouts/{id}/scene') in ops
assert ('PUT', '/api/exhibitions/{id}/geometry') in ops
assert ('POST','/api/visits/start') in ops
assert len(ops) >= 40
print(f'PASS: {len(ops)} OpenAPI operations, {len(schema["$defs"])} domain types, '
      f'fixtures JSON and PNG/GLB signatures valid')
