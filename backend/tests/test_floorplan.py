"""Day 11: image analysis, crop projection and safe manual approval boundaries."""
from pathlib import Path

import cv2
import numpy as np
import pytest

from app.services.floorplan import detect_wall_candidates


def encode(image):
    ok, data = cv2.imencode('.png', image)
    assert ok
    return data.tobytes()


def analyze(image, bounds=None):
    height, width = image.shape
    return detect_wall_candidates(encode(image), 12, 8, bounds or {
        'x': 0, 'y': 0, 'width': width, 'height': height,
    })


def has_wall(candidates, axis, center):
    key = 'zM' if axis == 'horizontal' else 'xM'
    other = 'xM' if axis == 'horizontal' else 'zM'
    return any(abs(c['p1'][key] - center) < .15
               and c['p1'][key] == c['p2'][key]
               and abs(c['p2'][other] - c['p1'][other]) > 2
               for c in candidates)


def test_official_fixture_detects_internal_axes_and_bounded_meters():
    fixture = Path(__file__).resolve().parents[2] / 'fixtures/floorplan_orthogonal.png'
    image = cv2.imread(str(fixture), cv2.IMREAD_GRAYSCALE)
    candidates, warnings = analyze(image)
    assert any(c['p1']['zM'] == c['p2']['zM'] and .2 < c['p1']['zM'] < 7.8 for c in candidates)
    assert any(c['p1']['xM'] == c['p2']['xM'] and .2 < c['p1']['xM'] < 11.8 for c in candidates)
    for candidate in candidates:
        assert candidate['source'] == 'detected'
        assert 0 <= candidate['confidence'] <= 1
        for point in (candidate['p1'], candidate['p2']):
            assert 0 <= point['xM'] <= 12 and 0 <= point['zM'] <= 8
    assert warnings  # Suggestions always require human review.


@pytest.mark.parametrize('scale', [1, 2])
def test_offset_crop_and_non_square_resize_keep_meter_projection(scale):
    image = np.full((600, 1000), 255, dtype=np.uint8)
    cv2.line(image, (220, 250), (780, 250), 0, 5)
    cv2.line(image, (500, 120), (500, 380), 0, 5)
    resized = cv2.resize(image, None, fx=scale, fy=scale)
    candidates, _ = analyze(resized, dict(x=100*scale, y=50*scale,
                                        width=800*scale, height=400*scale))
    assert has_wall(candidates, 'horizontal', 4)
    assert has_wall(candidates, 'vertical', 6)


def test_faint_walls_under_uneven_lighting_are_detected():
    image = np.tile(np.linspace(170, 240, 800).astype(np.uint8), (400, 1))
    # Low contrast edges are intentional: do not depend on fixed Canny cutoffs.
    image[198:203, 80:720] -= 20
    image[60:340, 398:403] -= 20
    candidates, _ = analyze(image)
    assert has_wall(candidates, 'horizontal', 4)
    assert has_wall(candidates, 'vertical', 6)


def test_blank_image_returns_empty_candidates_with_manual_fallback_warning():
    candidates, warnings = analyze(np.full((400, 600), 255, dtype=np.uint8))
    assert candidates == []
    assert warnings


@pytest.mark.parametrize('bounds', [
    dict(x=-1, y=0, width=100, height=100),
    dict(x=0, y=0, width=0, height=100),
    dict(x=100, y=0, width=101, height=100),
])
def test_invalid_crop_is_rejected(bounds):
    with pytest.raises(ValueError, match='imageBoundsPx'):
        analyze(np.full((200, 200), 255, dtype=np.uint8), bounds)


def test_invalid_image_is_rejected():
    with pytest.raises(ValueError):
        detect_wall_candidates(b'not an image', 12, 8,
                               dict(x=0, y=0, width=100, height=100))
