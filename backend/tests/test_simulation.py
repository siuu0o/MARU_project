from copy import deepcopy

from app.simulation.engine import run_comparison


def sample_input():
    walls = [
        {"id": "n", "p1": {"xM": 0, "zM": 0}, "p2": {"xM": 8, "zM": 0}, "thicknessM": 0.1},
        {"id": "e", "p1": {"xM": 8, "zM": 0}, "p2": {"xM": 0, "zM": 0}, "thicknessM": 0.1},
    ]
    return {
        "exhibition": {"id": "e", "widthM": 8, "depthM": 8, "geometryVersion": 1},
        "geometry": {"walls": walls, "doors": [
            {"id": "in", "wallId": "n", "offsetM": 3.5, "widthM": 1, "role": "both"}
        ]},
        "artworks": [{"id": "a1", "kind": "painting"}],
        "layouts": [{"layoutId": "A", "version": 1, "placements": [
            {"artworkId": "a1", "mode": "wall", "wallId": "e", "offsetM": 4, "side": 1,
             "widthM": 1, "heightM": 1, "depthM": 0.03, "rotationDeg": 0}
        ]}, {"layoutId": "B", "version": 1, "placements": [
            {"artworkId": "a1", "mode": "wall", "wallId": "e", "offsetM": 3, "side": 1,
             "widthM": 1, "heightM": 1, "depthM": 0.03, "rotationDeg": 0}
        ]}],
    }


def test_simulation_is_seed_and_layout_order_deterministic():
    snapshot = sample_input()
    params = {"visitorCount": 3, "repetitions": 2, "minStaySec": 10, "maxStaySec": 20,
              "arrivalsPerHour": 60, "seed": 42, "cellSizeM": 0.5}
    first = run_comparison(snapshot, params)
    reversed_snapshot = deepcopy(snapshot)
    reversed_snapshot["layouts"].reverse()
    second = run_comparison(reversed_snapshot, params)
    assert first == second
    assert set(first) == {"A", "B"}
    assert all(result["heatmap"]["counts"] for result in first.values())
