from __future__ import annotations

from heapq import heappop, heappush
from math import ceil, hypot
from typing import Callable

import numpy as np

ENGINE_VERSION = "maru-a-star-1.0.0"
TICK_SEC = 0.5
CONGESTION_ALPHA = 2.0
WALK_SPEED_MPS = (0.8, 1.6)


def _cell(point_x: float, point_z: float, cell_size: float, cols: int, rows: int) -> tuple[int, int]:
    return (max(0, min(rows - 1, int(point_z / cell_size))),
            max(0, min(cols - 1, int(point_x / cell_size))))


def _wall_start_and_tangent(wall: dict) -> tuple[float, float, float, float]:
    p1, p2 = wall["p1"], wall["p2"]
    dx, dz = p2["xM"] - p1["xM"], p2["zM"] - p1["zM"]
    length = hypot(dx, dz)
    return p1["xM"], p1["zM"], dx / length, dz / length


def _door_span(door: dict, wall: dict) -> tuple[float, float]:
    x1, z1, tx, tz = _wall_start_and_tangent(wall)
    start = z1 if abs(tz) > 0.5 else x1
    direction = tz if abs(tz) > 0.5 else tx
    a = start + door["offsetM"] * (1 if direction >= 0 else -1)
    b = a + door["widthM"] * (1 if direction >= 0 else -1)
    return min(a, b), max(a, b)


def build_grid(snapshot: dict, layout: dict, cell_size: float) -> tuple[np.ndarray, int, int]:
    width, depth = snapshot["exhibition"]["widthM"], snapshot["exhibition"]["depthM"]
    cols, rows = ceil(width / cell_size), ceil(depth / cell_size)
    blocked = np.zeros((rows, cols), dtype=bool)
    centers_x = (np.arange(cols) + 0.5) * cell_size
    centers_z = (np.arange(rows) + 0.5) * cell_size

    for wall in snapshot["geometry"]["walls"]:
        p1, p2 = wall["p1"], wall["p2"]
        door_rows = [door for door in snapshot["geometry"]["doors"] if door["wallId"] == wall["id"]]
        tolerance = wall["thicknessM"] / 2 + cell_size * 0.25
        vertical = abs(p2["xM"] - p1["xM"]) < 1e-6
        if vertical:
            x, z_min, z_max = p1["xM"], min(p1["zM"], p2["zM"]), max(p1["zM"], p2["zM"])
            for row, z in enumerate(centers_z):
                if not z_min <= z <= z_max:
                    continue
                if any(_door_span(door, wall)[0] <= z <= _door_span(door, wall)[1] for door in door_rows):
                    continue
                blocked[row, np.abs(centers_x - x) <= tolerance] = True
        else:
            z, x_min, x_max = p1["zM"], min(p1["xM"], p2["xM"]), max(p1["xM"], p2["xM"])
            for col, x in enumerate(centers_x):
                if not x_min <= x <= x_max:
                    continue
                if any(_door_span(door, wall)[0] <= x <= _door_span(door, wall)[1] for door in door_rows):
                    continue
                blocked[np.abs(centers_z - z) <= tolerance, col] = True

    for placement in layout["placements"]:
        if placement["mode"] != "floor":
            continue
        angle = np.deg2rad(placement["rotationDeg"])
        half_x = (abs(np.cos(angle)) * placement["widthM"] + abs(np.sin(angle)) * placement["depthM"]) / 2
        half_z = (abs(np.sin(angle)) * placement["widthM"] + abs(np.cos(angle)) * placement["depthM"]) / 2
        x, z = placement["xM"], placement["zM"]
        blocked |= ((np.abs(centers_x[None, :] - x) <= half_x)
                    & (np.abs(centers_z[:, None] - z) <= half_z))
    return blocked, cols, rows


def _nearest_free(target: tuple[int, int], blocked: np.ndarray, max_radius: int | None = None) -> list[tuple[int, int]]:
    rows, cols = blocked.shape
    candidates: list[tuple[float, tuple[int, int]]] = []
    tr, tc = target
    radius_limit = max_radius if max_radius is not None else max(rows, cols)
    for radius in range(radius_limit + 1):
        for row in range(max(0, tr-radius), min(rows, tr+radius+1)):
            for col in range(max(0, tc-radius), min(cols, tc+radius+1)):
                if blocked[row, col] or max(abs(row-tr), abs(col-tc)) != radius:
                    continue
                candidates.append((hypot(row-tr, col-tc), (row, col)))
        if candidates:
            return [cell for _, cell in sorted(candidates)]
    return []


def _door_cells(snapshot: dict, blocked: np.ndarray, cell_size: float, cols: int, rows: int, role: str) -> list[tuple[int, int]]:
    cells = []
    for door in snapshot["geometry"]["doors"]:
        if door["role"] not in {role, "both"}:
            continue
        wall = next((item for item in snapshot["geometry"]["walls"] if item["id"] == door["wallId"]), None)
        if not wall:
            continue
        x1, z1, tx, tz = _wall_start_and_tangent(wall)
        distance = door["offsetM"] + door["widthM"] / 2
        x = x1 + distance * tx
        z = z1 + distance * tz
        desired = _cell(x, z, cell_size, cols, rows)
        cells.extend(_nearest_free(desired, blocked, max_radius=4))
    return sorted(set(cells))


def _artwork_targets(snapshot: dict, layout: dict, blocked: np.ndarray, cell_size: float) -> dict[str, list[tuple[int, int]]]:
    rows, cols = blocked.shape
    targets: dict[str, list[tuple[int, int]]] = {}
    for placement in layout["placements"]:
        if placement["mode"] != "wall":
            continue
        artwork = next((item for item in snapshot["artworks"] if item["id"] == placement["artworkId"]), None)
        wall = next((item for item in snapshot["geometry"]["walls"] if item["id"] == placement["wallId"]), None)
        if not artwork or artwork["kind"] == "sculpture" or not wall:
            continue
        x1, z1, tx, tz = _wall_start_and_tangent(wall)
        # cross(tangent, up) gives the room-plane wall normal used by Placement.side.
        nx, nz = -tz * placement["side"], tx * placement["side"]
        center_x = x1 + placement["offsetM"] * tx + nx * (wall["thicknessM"] / 2 + 0.95)
        center_z = z1 + placement["offsetM"] * tz + nz * (wall["thicknessM"] / 2 + 0.95)
        half_span = placement["widthM"] / 2 + 0.5
        goals = []
        for row in range(rows):
            z = (row + 0.5) * cell_size
            for col in range(cols):
                if blocked[row, col]:
                    continue
                x = (col + 0.5) * cell_size
                along = (x-x1)*tx + (z-z1)*tz
                normal = (x-x1)*nx + (z-z1)*nz
                if (abs(along-placement["offsetM"]) <= half_span
                        and 0.7 <= normal <= 1.2):
                    goals.append((row, col))
        if goals:
            targets[artwork["id"]] = sorted(goals)
    return targets


def _astar(start: tuple[int, int], goals: list[tuple[int, int]], blocked: np.ndarray,
           occupancy: np.ndarray, cell_size: float) -> list[tuple[int, int]]:
    goal_set = set(goals)
    if not goal_set or blocked[start]:
        return []
    if start in goal_set:
        return [start]
    rows, cols = blocked.shape
    def heuristic(cell):
        return min(abs(cell[0]-g[0]) + abs(cell[1]-g[1]) for g in goals) * cell_size
    frontier = [(heuristic(start), 0.0, start)]
    previous: dict[tuple[int, int], tuple[int, int] | None] = {start: None}
    cost = {start: 0.0}
    while frontier:
        _, current_cost, current = heappop(frontier)
        if current in goal_set:
            path = [current]
            while previous[path[-1]] is not None:
                path.append(previous[path[-1]])
            return list(reversed(path))
        if current_cost > cost.get(current, float("inf")):
            continue
        for dr, dc in ((-1, 0), (0, -1), (0, 1), (1, 0)):
            nxt = current[0] + dr, current[1] + dc
            if not (0 <= nxt[0] < rows and 0 <= nxt[1] < cols) or blocked[nxt]:
                continue
            new_cost = current_cost + cell_size + CONGESTION_ALPHA * float(occupancy[nxt])
            if new_cost >= cost.get(nxt, float("inf")):
                continue
            cost[nxt], previous[nxt] = new_cost, current
            heappush(frontier, (new_cost + heuristic(nxt), new_cost, nxt))
    return []


def _profile_generator(seed: int, repeat_id: int) -> np.random.Generator:
    return np.random.default_rng(np.random.SeedSequence([seed, repeat_id, 0xA8B1]))


def _make_profiles(params: dict, artwork_ids: list[str], repeat_id: int) -> list[dict]:
    rng = _profile_generator(params["seed"], repeat_id)
    count = params["visitorCount"]
    arrival_gap = 3600 / params["arrivalsPerHour"]
    arrivals = np.cumsum(rng.exponential(arrival_gap, count))
    profiles = []
    for agent_id in range(count):
        profiles.append({
            "speed": float(rng.uniform(*WALK_SPEED_MPS)),
            "stay": float(rng.uniform(params["minStaySec"], params["maxStaySec"])),
            "visit_fraction": float(rng.uniform(0.5, 1.0)),
            "arrival": float(arrivals[agent_id]),
            "interest": {art_id: float(rng.random()) for art_id in sorted(artwork_ids)},
        })
    return profiles


def _simulate_repeat(snapshot: dict, layout: dict, params: dict, repeat_id: int,
                     report_progress: Callable[[int], None] | None = None) -> dict:
    cell_size = params["cellSizeM"]
    blocked, cols, rows = build_grid(snapshot, layout, cell_size)
    starts = _door_cells(snapshot, blocked, cell_size, cols, rows, "entrance")
    exits = _door_cells(snapshot, blocked, cell_size, cols, rows, "exit")
    if not starts or not exits:
        raise ValueError("도면에서 접근 가능한 입구 또는 출구 셀을 찾지 못했습니다.")
    targets = _artwork_targets(snapshot, layout, blocked, cell_size)
    artwork_ids = sorted(targets)
    profiles = _make_profiles(params, artwork_ids, repeat_id)
    occupancy = np.zeros((rows, cols), dtype=np.int32)
    active_occupancy = np.zeros((rows, cols), dtype=np.int32)
    active_visitors: list[tuple[float, set[tuple[int, int]]]] = []
    distances, travel_times, wait_times = [], [], []
    views = {art_id: [] for art_id in artwork_ids}
    sample_paths = []
    for agent_id, profile in enumerate(profiles):
        arrival = profile["arrival"]
        while active_visitors and active_visitors[0][0] <= arrival:
            _, occupied_cells = active_visitors.pop(0)
            for occupied_cell in occupied_cells:
                active_occupancy[occupied_cell] = max(0, active_occupancy[occupied_cell] - 1)
        stream = np.random.default_rng(np.random.SeedSequence([params["seed"], repeat_id, agent_id, 0xF00D]))
        start = starts[agent_id % len(starts)]
        current = start
        unvisited = set(artwork_ids)
        target_count = min(len(artwork_ids), max(0, int(ceil(len(artwork_ids) * profile["visit_fraction"]))))
        distance_m, movement_s, wait_s = 0.0, 0.0, 0.0
        agent_path = [current]
        agent_cells = {current}
        total_dwell = 0.0
        visited_count = 0
        while unvisited and visited_count < target_count:
            reachable = []
            for art_id in sorted(unvisited):
                route = _astar(current, targets[art_id], blocked, active_occupancy, cell_size)
                if route:
                    route_distance = max(0, len(route)-1) * cell_size
                    crowd = float(np.mean([active_occupancy[cell] for cell in route])) if route else 0.0
                    normalized_distance = route_distance / max(snapshot["exhibition"]["widthM"] + snapshot["exhibition"]["depthM"], cell_size)
                    interest = profile["interest"][art_id]
                    normalized_crowding = min(1.0, crowd / max(1.0, params["visitorCount"] * 0.1))
                    score = 0.5 * normalized_distance - 0.35 * interest + 0.15 * normalized_crowding
                    reachable.append((score, art_id, route))
            if not reachable:
                break
            _, chosen, route = min(reachable, key=lambda item: (item[0], item[1]))
            unvisited.remove(chosen)
            visited_count += 1
            for cell in route[1:]:
                current_count = int(occupancy[cell])
                if current_count > 0:
                    wait_s += TICK_SEC
                occupancy[cell] += 1
                agent_cells.add(cell)
            current = route[-1]
            step_count = max(0, len(route)-1)
            distance_m += step_count * cell_size
            movement_s += step_count * cell_size / profile["speed"]
            agent_path.extend(route[1:])
            dwell = profile["stay"]
            total_dwell += dwell
            views[chosen].append(dwell)
        route_to_exit = _astar(current, exits, blocked, active_occupancy, cell_size)
        if route_to_exit:
            for cell in route_to_exit[1:]:
                current_count = int(occupancy[cell])
                if current_count > 0:
                    wait_s += TICK_SEC
                occupancy[cell] += 1
                agent_cells.add(cell)
            step_count = max(0, len(route_to_exit)-1)
            distance_m += step_count * cell_size
            movement_s += step_count * cell_size / profile["speed"]
            agent_path.extend(route_to_exit[1:])
        distances.append(distance_m)
        travel_times.append(movement_s)
        wait_times.append(wait_s)
        for cell in agent_cells:
            active_occupancy[cell] += 1
        active_visitors.append((arrival + movement_s + total_dwell, agent_cells))
        if agent_id < 3:
            sample_paths.append({"agentId": agent_id, "arrivalSec": round(profile["arrival"], 3),
                                 "cells": [[int(r), int(c)] for r, c in agent_path]})
        if report_progress and (agent_id + 1) % max(1, params["visitorCount"] // 5) == 0:
            report_progress(agent_id + 1)
    metrics = {
        "meanTravelDistanceM": float(np.mean(distances)),
        "stdTravelDistanceM": float(np.std(distances)),
        "meanTravelTimeSec": float(np.mean(travel_times)),
        "stdTravelTimeSec": float(np.std(travel_times)),
        "meanCongestionWaitSec": float(np.mean(wait_times)),
        "stdCongestionWaitSec": float(np.std(wait_times)),
        "completedVisitors": float(len(profiles)),
        "repeatId": float(repeat_id),
    }
    for artwork_id in artwork_ids:
        metrics[f"visitRate_{artwork_id}"] = len(views[artwork_id]) / max(1, len(profiles))
        metrics[f"meanStaySec_{artwork_id}"] = float(np.mean(views[artwork_id])) if views[artwork_id] else 0.0
    heatmap = {"rows": rows, "cols": cols, "cellSizeM": cell_size,
               "counts": occupancy.reshape(-1).astype(int).tolist()}
    path_artifact = {"repeatId": repeat_id, "samplePaths": sample_paths}
    return {"metrics": metrics, "heatmap": heatmap, "paths": path_artifact}


def run_comparison(snapshot: dict, params: dict,
                   report_progress: Callable[[str, int, int], None] | None = None) -> dict[str, dict]:
    """Compute two layouts from one immutable input snapshot with identical profiles."""
    layout_results: dict[str, dict] = {}
    layouts = sorted(snapshot["layouts"], key=lambda item: item["layoutId"])
    for layout in layouts:
        repeat_results = []
        for repeat_id in range(params["repetitions"]):
            def progress(done: int):
                if report_progress:
                    report_progress(layout["layoutId"], repeat_id * params["visitorCount"] + done,
                                    params["repetitions"] * params["visitorCount"] * len(layouts))
            repeat_results.append(_simulate_repeat(snapshot, layout, params, repeat_id, progress))
        metric_keys = sorted(repeat_results[0]["metrics"])
        metrics = {}
        for key in metric_keys:
            values = [result["metrics"][key] for result in repeat_results]
            metrics[key] = float(np.mean(values))
            metrics[f"std_{key}"] = float(np.std(values))
        # Average heatmap counts across repetitions; retain decimals as expected values.
        heatmaps = [result["heatmap"] for result in repeat_results]
        avg_counts = np.mean([h["counts"] for h in heatmaps], axis=0).round(4).tolist()
        heatmap = {**heatmaps[0], "counts": avg_counts}
        path_artifact = {"repeatPaths": [result["paths"] for result in repeat_results]}
        layout_results[layout["layoutId"]] = {"metrics": metrics, "heatmap": heatmap, "paths": path_artifact}
    return layout_results
