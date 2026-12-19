from __future__ import annotations

from dataclasses import dataclass
from math import hypot

import cv2
import numpy as np


@dataclass(frozen=True)
class WallCandidate:
    p1: dict[str, float]
    p2: dict[str, float]
    confidence: float
    source: str = "detected"

    def as_dict(self) -> dict:
        return {"p1": self.p1, "p2": self.p2, "confidence": self.confidence, "source": self.source}


def _merge_intervals(intervals: list[tuple[int, int]], max_gap: int) -> list[tuple[int, int]]:
    if not intervals:
        return []
    merged: list[list[int]] = []
    for start, end in sorted((min(a, b), max(a, b)) for a, b in intervals):
        if not merged or start - merged[-1][1] > max_gap:
            merged.append([start, end])
        else:
            merged[-1][1] = max(merged[-1][1], end)
    return [(start, end) for start, end in merged]


def _cluster_lines(lines: list[tuple[int, int, int]], tolerance: int) -> list[tuple[int, list[tuple[int, int]]]]:
    """Merge thick parallel strokes into a single centerline and collect spans."""
    if not lines:
        return []
    groups: list[list[tuple[int, int, int]]] = []
    for coordinate, start, end in sorted(lines):
        if not groups or coordinate - round(sum(x[0] for x in groups[-1]) / len(groups[-1])) > tolerance:
            groups.append([(coordinate, start, end)])
        else:
            groups[-1].append((coordinate, start, end))
    return [
        (round(sum(row[0] for row in group) / len(group)), [(row[1], row[2]) for row in group])
        for group in groups
    ]


def detect_wall_candidates(
    image_bytes: bytes,
    width_m: float,
    depth_m: float,
    bounds: dict[str, float],
) -> tuple[list[dict], list[str]]:
    """Return orthogonal Hough candidates in room-local meter coordinates.

    This intentionally produces editable suggestions. It does not mutate geometry
    or claim that detected lines represent all walls in the source image.
    """
    image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
    if image is None or image.size == 0:
        raise ValueError("도면 이미지를 읽을 수 없습니다.")
    image_height, image_width = image.shape[:2]
    if image_width > 12_000 or image_height > 12_000 or image_width * image_height > 40_000_000:
        raise ValueError("도면 이미지 해상도가 처리 한도를 초과합니다.")

    x0, y0 = int(round(bounds["x"])), int(round(bounds["y"]))
    crop_w, crop_h = int(round(bounds["width"])), int(round(bounds["height"]))
    if x0 < 0 or y0 < 0 or crop_w < 1 or crop_h < 1 or x0 + crop_w > image_width or y0 + crop_h > image_height:
        raise ValueError("imageBoundsPx가 원본 이미지 범위를 벗어났습니다.")
    crop = image[y0:y0 + crop_h, x0:x0 + crop_w]
    blur = cv2.GaussianBlur(crop, (3, 3), 0)
    minimum_axis = min(crop_w, crop_h)
    min_length = max(20, round(minimum_axis * 0.035))
    max_gap = max(6, round(minimum_axis * 0.018))
    line_threshold = max(18, round(minimum_axis * 0.025))
    # Local thresholding keeps faint strokes under uneven illumination. Separate
    # axis openings suppress lettering/noise before joining small stroke gaps.
    binary = cv2.adaptiveThreshold(blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                   cv2.THRESH_BINARY_INV, 31, 7)
    axis_kernel = max(3, min_length // 2)
    horizontal_mask = cv2.morphologyEx(binary, cv2.MORPH_OPEN,
                                     np.ones((1, axis_kernel), np.uint8))
    vertical_mask = cv2.morphologyEx(binary, cv2.MORPH_OPEN,
                                   np.ones((axis_kernel, 1), np.uint8))
    strokes = cv2.morphologyEx(cv2.bitwise_or(horizontal_mask, vertical_mask),
                              cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    detected = cv2.HoughLinesP(strokes, 1, np.pi / 180, line_threshold,
                               minLineLength=min_length, maxLineGap=max_gap)

    horizontal: list[tuple[int, int, int]] = []
    vertical: list[tuple[int, int, int]] = []
    if detected is not None:
        for raw in detected[:, 0, :]:
            x1, y1, x2, y2 = (int(value) for value in raw)
            dx, dy = x2 - x1, y2 - y1
            length = hypot(dx, dy)
            if length < min_length:
                continue
            axis_slack = max(2, round(length * 0.025))
            if abs(dy) <= axis_slack:
                horizontal.append((round((y1 + y2) / 2), min(x1, x2), max(x1, x2)))
            elif abs(dx) <= axis_slack:
                vertical.append((round((x1 + x2) / 2), min(y1, y2), max(y1, y2)))

    axis_merge = max(4, round(minimum_axis * 0.022))
    candidates: list[dict] = []
    for coordinate, intervals in _cluster_lines(horizontal, axis_merge):
        for start, end in _merge_intervals(intervals, max_gap):
            span = end - start
            if span < min_length:
                continue
            candidates.append({"axis": "h", "c": coordinate, "a": start, "b": end,
                               "length": span, "axisSize": crop_w})
    for coordinate, intervals in _cluster_lines(vertical, axis_merge):
        for start, end in _merge_intervals(intervals, max_gap):
            span = end - start
            if span < min_length:
                continue
            candidates.append({"axis": "v", "c": coordinate, "a": start, "b": end,
                               "length": span, "axisSize": crop_h})

    candidates.sort(key=lambda item: (item["axis"], item["c"], item["a"]))
    warnings: list[str] = []
    if len(candidates) > 200:
        candidates = candidates[:200]
        warnings.append("벽선 후보가 200개를 초과해 일부 결과를 생략했습니다.")
    wall_candidates = []
    for line in candidates:
        if line["axis"] == "h":
            endpoints = ((line["a"], line["c"]), (line["b"], line["c"]))
        else:
            endpoints = ((line["c"], line["a"]), (line["c"], line["b"]))
        points = []
        for px, py in endpoints:
            points.append({"xM": round(max(0, min(width_m, px / crop_w * width_m)), 4),
                           "zM": round(max(0, min(depth_m, py / crop_h * depth_m)), 4)})
        confidence = min(0.98, round(0.55 + 0.4 * line["length"] / max(line["axisSize"], 1), 3))
        wall_candidates.append({"p1": points[0], "p2": points[1], "confidence": confidence, "source": "detected"})
    if not wall_candidates:
        warnings.append("수평·수직 벽선을 찾지 못했습니다. 빈 후보로 반환했으므로 수동 편집을 사용하세요.")
    else:
        warnings.append("자동 검출 결과는 후보입니다. 사용 전에 도면에서 위치와 길이를 확인하세요.")
    return wall_candidates, warnings
