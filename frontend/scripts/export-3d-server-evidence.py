"""Validate private raw captures, then export a public copy without signed URLs."""
import json
from pathlib import Path
import runpy
import shutil

FRONTEND = Path(__file__).resolve().parents[1]
# Validate the original, unmodified server responses before redacting a copy.
checked = runpy.run_path(str(Path(__file__).with_name('check-3d-server-evidence.py')))
target = FRONTEND / 'docs/test-results/day8-3d'
target.mkdir(parents=True, exist_ok=True)


def redact(value):
    if isinstance(value, dict):
        # Both fields are optional in v3; numeric Placement evidence is untouched.
        return {key: redact(child) for key, child in value.items() if key not in {'assetUrl', 'posterUrl'}}
    if isinstance(value, list):
        return [redact(child) for child in value]
    return value


for capture in checked['captures']:
    original = json.loads(capture.read_text(encoding='utf-8'))
    public = redact(original)
    public['redactions'] = ['Optional assetUrl/posterUrl fields omitted; original captures validated before export']
    serialized = json.dumps(public, ensure_ascii=False, indent=2)
    assert not any(secret in serialized for secret in ['X-Amz-', 'AWSAccessKeyId=', 'lockToken', 'csrfToken', 'maru_session'])
    (target / capture.name).write_text(serialized + '\n', encoding='utf-8')

for name in ['3d-real-image-glb.png', '2d-same-placement.png', '3d-independent-b.png', '3d-conflict-recovered.png']:
    sources = list((FRONTEND / 'docs/test-results/day8-3d-artifacts').glob(f'*/{name}'))
    assert len(sources) == 1, name
    shutil.copyfile(sources[0], target / name)

print('PASS: exported 4 redacted JSON captures and 4 screenshots; original data remains private')
