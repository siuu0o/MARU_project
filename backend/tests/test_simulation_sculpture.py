"""Sculptures are viewing targets (agreed 2026-11-26, ADR-0002) as well as obstacles."""
from copy import deepcopy
from math import hypot

from app.simulation import engine
from app.simulation.engine import build_grid, run_comparison

PARAMS = {"visitorCount": 20, "repetitions": 2, "minStaySec": 5, "maxStaySec": 10,
          "arrivalsPerHour": 600, "seed": 42, "cellSizeM": 0.5}


def room(sculpture_a, sculpture_b):
    walls = [
        {"id": "n", "p1": {"xM": 0, "zM": 0}, "p2": {"xM": 12, "zM": 0}, "thicknessM": 0.1},
        {"id": "e", "p1": {"xM": 12, "zM": 0}, "p2": {"xM": 12, "zM": 8}, "thicknessM": 0.1},
        {"id": "s", "p1": {"xM": 12, "zM": 8}, "p2": {"xM": 0, "zM": 8}, "thicknessM": 0.1},
        {"id": "w", "p1": {"xM": 0, "zM": 8}, "p2": {"xM": 0, "zM": 0}, "thicknessM": 0.1},
    ]
    painting = {"artworkId": "p1", "mode": "wall", "wallId": "n", "offsetM": 2, "side": 1,
                "centerYM": 1.5, "widthM": 1.2, "heightM": 0.8, "depthM": 0.03, "rotationDeg": 0}

    def sculpture(x, z):
        return {"artworkId": "s1", "mode": "floor", "xM": x, "zM": z,
                "widthM": 0.8, "heightM": 1.3, "depthM": 0.8, "rotationDeg": 9}
    return {
        "exhibition": {"id": "x", "widthM": 12, "depthM": 8, "geometryVersion": 1},
        "geometry": {"walls": walls, "doors": [
            {"id": "d", "wallId": "s", "offsetM": 10, "widthM": 0.9, "role": "both"}]},
        "artworks": [{"id": "p1", "kind": "painting"}, {"id": "s1", "kind": "sculpture"}],
        "layouts": [{"layoutId": "A", "version": 1, "placements": [painting, sculpture(*sculpture_a)]},
                    {"layoutId": "B", "version": 1, "placements": [painting, sculpture(*sculpture_b)]}],
    }


def test_sculpture_viewing_cells_surround_its_obstacle_footprint():
    snapshot = room((6, 4), (6, 4))
    layout = snapshot["layouts"][0]
    blocked, _, _ = build_grid(snapshot, layout, 0.5)
    targets = engine._artwork_targets(snapshot, layout, blocked, 0.5)
    assert set(targets) == {"p1", "s1"}
    s = layout["placements"][1]
    hx, hz = engine._floor_half_extents(s)
    rows = {r for r, _ in targets["s1"]}
    cols = {c for _, c in targets["s1"]}
    for r, c in targets["s1"]:
        assert not blocked[r, c]
        gap = hypot(max(abs((c + .5) * .5 - s["xM"]) - hx, 0), max(abs((r + .5) * .5 - s["zM"]) - hz, 0))
        assert 0.7 <= gap <= 1.2
    # Reachable from every side of the sculpture, not only one.
    assert min(rows) * .5 < s["zM"] - hz and max(rows) * .5 > s["zM"] + hz
    assert min(cols) * .5 < s["xM"] - hx and max(cols) * .5 > s["xM"] + hx


def test_moving_only_a_sculpture_changes_results_and_reports_its_visits():
    # The 2026-11-26 EC2 report: A/B differed only by sculpture position and returned identical metrics.
    results = run_comparison(room((10.0, 1.1), (3.0, 6.0)), PARAMS)
    a, b = results["A"]["metrics"], results["B"]["metrics"]
    assert a["visitRate_s1"] > 0 and b["visitRate_s1"] > 0
    assert a["meanStaySec_s1"] > 0 and b["meanStaySec_s1"] > 0
    assert a["meanTravelDistanceM"] != b["meanTravelDistanceM"]
    assert a["completedVisitors"] == b["completedVisitors"] == PARAMS["visitorCount"]


def test_sculpture_targets_keep_seed_and_layout_order_determinism():
    snapshot = room((10.0, 1.1), (3.0, 6.0))
    first = run_comparison(deepcopy(snapshot), PARAMS)
    reordered = deepcopy(snapshot)
    reordered["layouts"].reverse()
    assert run_comparison(reordered, PARAMS) == first


def test_paths_never_enter_sculpture_footprint():
    snapshot = room((6, 4), (6, 4))
    blocked, _, _ = build_grid(snapshot, snapshot["layouts"][0], 0.5)
    result = engine._simulate_repeat(snapshot, snapshot["layouts"][0], PARAMS, 0)
    for path in result["paths"]["samplePaths"]:
        assert all(not blocked[r, c] for r, c in path["cells"])


def test_head_on_pair_at_single_cell_door_does_not_gridlock():
    # Regression: entering and exiting visitors facing each other at a one-cell "both" door
    # waited forever (CONGESTION_DEADLOCK) once sculptures kept visitors inside longer.
    snapshot = room((6, 4), (6, 4))
    params = {**PARAMS, "arrivalsPerHour": 600, "repetitions": 1}
    result = engine._simulate_repeat(snapshot, snapshot["layouts"][0], params, 0)
    assert result["metrics"]["completedVisitors"] == params["visitorCount"]


def test_result_metric_keys_are_only_meaningful_aggregates():
    metrics = run_comparison(room((10.0, 1.1), (3.0, 6.0)), PARAMS)["A"]["metrics"]
    base = ["meanTravelDistanceM", "meanTravelTimeSec", "meanCongestionWaitSec", "completedVisitors",
            "visitRate_p1", "meanStaySec_p1", "visitRate_s1", "meanStaySec_s1"]
    spreads = ["stdTravelDistanceM", "stdTravelTimeSec", "stdCongestionWaitSec"]
    assert set(metrics) == set(base) | {f"std_{k}" for k in base} | set(spreads)
    assert not any(k.startswith("std_std") or "repeatId" in k for k in metrics)
