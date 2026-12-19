"""Independent checks of native FastAPI schemas and real HTTP responses."""
import json
import warnings
from pathlib import Path
import yaml
from jsonschema import Draft202012Validator, FormatChecker
ROOT = Path(__file__).resolve().parents[2]
CONTRACT = yaml.safe_load((ROOT / 'contracts/openapi.yaml').read_text())
DOMAIN = json.loads((ROOT / 'contracts/domain.schema.json').read_text())
METHODS = {'get', 'post', 'put', 'patch', 'delete'}


def resolve(value, document=CONTRACT):
    if isinstance(value, list): return [resolve(v, document) for v in value]
    if not isinstance(value, dict): return value
    if '$ref' in value:
        ref = value['$ref']; doc = DOMAIN if ref.startswith('./domain.schema.json') else document
        target = doc
        for key in ref.split('#', 1)[1].strip('/').split('/'): target = target[key]
        return resolve(target, doc)
    return {k: resolve(v, document) for k, v in value.items()}


def canonical(value, document):
    value = resolve(value, document)
    if isinstance(value, list): return [canonical(v, document) for v in value]
    if not isinstance(value, dict): return value
    result = {k: canonical(v, document) for k, v in value.items()
              if k not in {'title', 'description', 'default', 'discriminator', 'examples'}}
    # Property names can themselves be 'title' or 'description'; those are wire fields.
    if 'properties' in value:
        result['properties'] = {name: canonical(schema, document) for name, schema in value['properties'].items()}
    if 'const' in result: result['enum'] = [result.pop('const')]
    if 'enum' in result:
        result.pop('type', None); result['enum'] = sorted(result['enum'], key=str)
    if 'required' in result: result['required'] = sorted(result['required'])
    return result


def validate_response(response, path, method):
    op = CONTRACT['paths'][path][method]; status = str(response.status_code)
    if status not in op['responses']:
        gap = method == 'post' and status == '422' and path in {
            '/api/visits/{sessionId}/finish', '/api/visits/{sessionId}/revoke'}
        assert gap, (method, path, status, 'undocumented status')
        warnings.warn(f'ADR-0001 unresolved contract gap: {method} {path} 422', stacklevel=2)
        Draft202012Validator(DOMAIN['$defs']['ApiError']).validate(response.json())
        return
    if response.status_code == 204:
        assert response.content == b''; return
    media = response.headers.get('content-type', '').split(';')[0]
    schema = op['responses'][status].get('content', {}).get(media, {}).get('schema')
    assert schema is not None, (method, path, status, media)
    if media == 'application/json':
        Draft202012Validator(resolve(schema), format_checker=FormatChecker()).validate(response.json())
