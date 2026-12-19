from __future__ import annotations

from collections import deque
from heapq import heappop, heappush
from math import ceil, hypot
from typing import Callable

import numpy as np

ENGINE_VERSION = "maru-a-star-1.3.0"
TICK_SEC = 0.5
CONGESTION_ALPHA = 2.0
WALK_SPEED_MPS = (0.8, 1.6)
REPLAY_FRAME_TICKS = 2   # ADR-0007: one replay frame per 1.0 s of simulated time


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
        tolerance = wall["thicknessM"] / 2 + cell_size / 2 - 1e-9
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
        half_x, half_z = _floor_half_extents(placement)
        x, z = placement["xM"], placement["zM"]
        blocked |= ((np.abs(centers_x[None, :] - x) <= half_x)
                    & (np.abs(centers_z[:, None] - z) <= half_z))
    return blocked, cols, rows


def _floor_half_extents(placement: dict) -> tuple[float, float]:
    """Axis-aligned half extents of a rotated floor footprint (shared by blocking and viewing)."""
    angle = np.deg2rad(placement["rotationDeg"])
    half_x = (abs(np.cos(angle)) * placement["widthM"] + abs(np.sin(angle)) * placement["depthM"]) / 2
    half_z = (abs(np.sin(angle)) * placement["widthM"] + abs(np.cos(angle)) * placement["depthM"]) / 2
    return float(half_x), float(half_z)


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
        artwork = next((item for item in snapshot["artworks"] if item["id"] == placement["artworkId"]), None)
        if not artwork:
            continue
        if placement["mode"] == "floor":
            # Sculptures: free cells 0.7-1.2 m from the same footprint used as the obstacle,
            # mirroring the wall artwork viewing band. Reachable from any side.
            half_x, half_z = _floor_half_extents(placement)
            goals = []
            for row in range(rows):
                z = (row + 0.5) * cell_size
                for col in range(cols):
                    if blocked[row, col]:
                        continue
                    x = (col + 0.5) * cell_size
                    gap = hypot(max(abs(x - placement["xM"]) - half_x, 0.0),
                                max(abs(z - placement["zM"]) - half_z, 0.0))
                    if 0.7 <= gap <= 1.2:
                        goals.append((row, col))
            if goals:
                targets[artwork["id"]] = sorted(goals)
            continue
        wall = next((item for item in snapshot["geometry"]["walls"] if item["id"] == placement["wallId"]), None)
        if artwork["kind"] == "sculpture" or not wall:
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


_GOAL_DISTANCE_CACHE: dict[tuple, list[list[int]]] = {}


def _goal_distance(goals: tuple, rows: int, cols: int) -> list[list[int]]:
    """Exact Manhattan distance from every cell to its nearest goal (two-pass L1 transform), cached."""
    key = (goals, rows, cols)
    cached = _GOAL_DISTANCE_CACHE.get(key)
    if cached is not None:
        return cached
    far = rows + cols + 1
    d = [[far] * cols for _ in range(rows)]
    for r, c in goals:
        if 0 <= r < rows and 0 <= c < cols:
            d[r][c] = 0
    for r in range(rows):
        for c in range(cols):
            if r and d[r - 1][c] + 1 < d[r][c]: d[r][c] = d[r - 1][c] + 1
            if c and d[r][c - 1] + 1 < d[r][c]: d[r][c] = d[r][c - 1] + 1
    for r in range(rows - 1, -1, -1):
        for c in range(cols - 1, -1, -1):
            if r < rows - 1 and d[r + 1][c] + 1 < d[r][c]: d[r][c] = d[r + 1][c] + 1
            if c < cols - 1 and d[r][c + 1] + 1 < d[r][c]: d[r][c] = d[r][c + 1] + 1
    if len(_GOAL_DISTANCE_CACHE) > 512:
        _GOAL_DISTANCE_CACHE.clear()
    _GOAL_DISTANCE_CACHE[key] = d
    return d


def _astar(start: tuple[int, int], goals: list[tuple[int, int]], blocked: np.ndarray,
           occupancy: np.ndarray, cell_size: float) -> list[tuple[int, int]]:
    goal_set = set(goals)
    if not goal_set or blocked[start]:
        return []
    if start in goal_set:
        return [start]
    rows, cols = blocked.shape
    distance = _goal_distance(tuple(goals), rows, cols)

    def heuristic(cell):
        # Same value as min Manhattan distance to any goal × cell_size, looked up instead of rescanned.
        return distance[cell[0]][cell[1]] * cell_size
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
    return np.random.default_rng(seed + repeat_id)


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


def _wait_cycle(agent: dict, agents: list[dict], tick: int, max_len: int | None = None) -> list[dict] | None:
    """Walkers that each want the next one's cell and lead back to `agent` (a closed ring), or None.

    Every member must be ready to move this tick. Rotating the ring keeps one visitor per cell.
    """
    by_cell = {b["cell"]: b for b in agents if b["cell"] is not None and b["state"] not in ("WAITING", "FINISHED")}
    chain, seen, current = [agent], {agent["id"]}, agent
    while max_len is None or len(chain) <= max_len:
        holder = by_cell.get(current["route"][0])
        if (holder is None or holder["state"] not in ("WALKING", "EXITING") or not holder["route"]
                or tick < holder["ready"]):
            return None
        if holder is agent:
            return chain if len(chain) >= 2 else None
        if holder["id"] in seen:
            return None   # ring that does not include this agent; its own members will resolve it
        chain.append(holder); seen.add(holder["id"]); current = holder
    return None


def _replay_positions(agents: list[dict], tick: int, cell_size: float) -> list[list]:
    """ADR-0007: visitors inside the room at this tick as [agentId, xM, zM, state] (cell centres, meters)."""
    out = []
    for a in agents:
        if a["state"] in ("WAITING", "FINISHED") or a["cell"] is None:
            continue
        state = 1 if a["state"] == "VIEWING" else (2 if a.get("waited_tick") == tick else 0)
        row, col = a["cell"]
        out.append([a["id"], round((col + 0.5) * cell_size, 2), round((row + 0.5) * cell_size, 2), state])
    return out


def _simulate_repeat(snapshot: dict, layout: dict, params: dict, repeat_id: int,
                     report_progress: Callable[[int], None] | None = None,
                     profiles: list[dict] | None = None, record_replay: bool = False) -> dict:
    """Advance agents on a shared 0.5s clock; occupancy is never historical traffic."""
    cell_size = params["cellSizeM"]
    blocked, cols, rows = build_grid(snapshot, layout, cell_size)
    starts = _door_cells(snapshot, blocked, cell_size, cols, rows, "entrance")
    exits = _door_cells(snapshot, blocked, cell_size, cols, rows, "exit")
    if not starts or not exits:
        raise ValueError("도면에서 접근 가능한 입구 또는 출구 셀을 찾지 못했습니다.")
    targets = _artwork_targets(snapshot, layout, blocked, cell_size)
    artwork_ids = sorted(targets)
    if profiles is None:
        profiles = _make_profiles(params, sorted(a["id"] for a in snapshot["artworks"]), repeat_id)
    occupancy = np.zeros((rows, cols), dtype=np.int32)
    heat = np.zeros((rows, cols), dtype=np.int64)
    agents = []
    for agent_id, profile in enumerate(profiles):
        agents.append({"id": agent_id, "profile": profile, "state": "WAITING", "cell": None,
                       "remaining": set(artwork_ids), "visited": 0,
                       "limit": min(len(artwork_ids), ceil(len(artwork_ids) * profile["visit_fraction"])),
                       "route": deque(), "goal": None, "ready": 0,
                       "step_ticks": max(1, ceil(cell_size / profile["speed"] / TICK_SEC)),
                       "distance": 0.0, "movement": 0.0, "wait": 0.0, "path": []})
    views = {art_id: [] for art_id in artwork_ids}
    tick, finished, stalled = 0, 0, 0
    frames = [] if record_replay else None
    next_frame_tick = 0
    # Detect gridlock explicitly rather than fabricate completed visitors or loop forever.
    stall_limit = ceil((params["maxStaySec"] + rows * cols * cell_size / WALK_SPEED_MPS[0] + 30) / TICK_SEC)
    while finished < len(agents):
        changed = False
        if not any(a["state"] not in {"WAITING", "FINISHED"} for a in agents):
            arrivals = [ceil(a["profile"]["arrival"] / TICK_SEC) for a in agents if a["state"] == "WAITING"]
            if arrivals:
                tick = max(tick, min(arrivals))
        for a in agents:
            state = a["state"]
            if state == "FINISHED":
                continue
            if state == "WAITING":
                if tick * TICK_SEC < a["profile"]["arrival"]:
                    continue
                free = [cell for cell in starts if occupancy[cell] == 0]
                if not free:
                    a["wait"] += TICK_SEC
                    continue
                cell = free[a["id"] % len(free)]
                a["cell"] = cell; a["path"].append(cell); occupancy[cell] += 1
                a["state"] = "CHOOSE_TARGET"; changed = True
            if a["state"] == "VIEWING":
                if tick < a["ready"]:
                    continue
                a["state"] = "CHOOSE_TARGET"; changed = True
            if a["state"] == "CHOOSE_TARGET":
                choices = []
                if a["visited"] < a["limit"]:
                    for art_id in sorted(a["remaining"]):
                        route = _astar(a["cell"], targets[art_id], blocked, occupancy, cell_size)
                        if not route:
                            continue
                        distance = (len(route)-1) * cell_size
                        crowd = float(np.mean([occupancy[cell] for cell in route]))
                        score = (0.5 * distance / max(snapshot["exhibition"]["widthM"] + snapshot["exhibition"]["depthM"], cell_size)
                                 - 0.35 * a["profile"]["interest"][art_id]
                                 + 0.15 * min(1.0, crowd / max(1, params["visitorCount"] * 0.1)))
                        choices.append((score, art_id, route))
                if choices:
                    _, goal, route = min(choices, key=lambda item: (item[0], item[1]))
                    a["remaining"].remove(goal)
                    a["goal"] = goal; a["state"] = "WALKING"
                else:
                    route = _astar(a["cell"], exits, blocked, occupancy, cell_size)
                    if not route:
                        raise ValueError("UNREACHABLE_EXIT")
                    a["goal"] = None; a["state"] = "EXITING"
                a["route"] = deque(route[1:]); a["ready"] = tick + a["step_ticks"]
                changed = True
            if a["state"] not in {"WALKING", "EXITING"}:
                continue
            if a["route"] and tick >= a["ready"]:
                nxt = a["route"][0]
                swapped = False
                if occupancy[nxt] > 0:
                    # Head-on pair (e.g. entering vs exiting at a one-cell door): both want the
                    # other's cell, so they exchange places. Capacity stays one per cell.
                    cycle = _wait_cycle(a, agents, tick, max_len=2)   # head-on pair first (1.2.0 behaviour)
                    if cycle is None:
                        # Try a free detour; otherwise retain current cell and wait one tick.
                        dynamic = blocked | (occupancy > 0); dynamic[a["cell"]] = False
                        goals = exits if a["goal"] is None else targets[a["goal"]]
                        detour = _astar(a["cell"], goals, dynamic, occupancy, cell_size)
                        if len(detour) > 1:
                            a["route"] = deque(detour[1:]); nxt = a["route"][0]
                        else:
                            # 1.3.0: a closed ring of walkers (e.g. entering vs exiting crowd at a one-cell
                            # door) would otherwise gridlock; rotate it one cell, capacity stays one per cell.
                            cycle = _wait_cycle(a, agents, tick)
                            if cycle is None:
                                a["wait"] += TICK_SEC
                                a["waited_tick"] = tick   # replay state 2; observation only
                                continue
                    if cycle is not None:
                        for mover in cycle:
                            mover["cell"] = mover["route"].popleft(); mover["path"].append(mover["cell"])
                            mover["distance"] += cell_size
                            mover["movement"] += mover["step_ticks"] * TICK_SEC
                            mover["ready"] = tick + mover["step_ticks"]
                        swapped = changed = True
                if not swapped:
                    occupancy[a["cell"]] -= 1; occupancy[nxt] += 1
                    a["cell"] = a["route"].popleft(); a["path"].append(a["cell"])
                    a["distance"] += cell_size
                    a["movement"] += a["step_ticks"] * TICK_SEC
                    a["ready"] = tick + a["step_ticks"]; changed = True
            if not a["route"]:
                if a["state"] == "EXITING":
                    occupancy[a["cell"]] -= 1; a["state"] = "FINISHED"; finished += 1
                    if report_progress:
                        report_progress(finished)
                else:
                    dwell_ticks = max(1, ceil(a["profile"]["stay"] / TICK_SEC))
                    views[a["goal"]].append(dwell_ticks * TICK_SEC)
                    a["visited"] += 1; a["state"] = "VIEWING"; a["ready"] = tick + dwell_ticks
                changed = True
        heat += occupancy
        if np.any(occupancy > 1) or np.any(occupancy < 0):
            raise RuntimeError("CELL_CAPACITY_VIOLATION")
        stalled = 0 if changed else stalled + 1
        if stalled > stall_limit:
            raise ValueError("CONGESTION_DEADLOCK")
        if frames is not None:
            # The clock may jump while the room is empty; keep 1 s frames contiguous with empty ones.
            while next_frame_tick < tick:
                frames.append({"t": round(next_frame_tick * TICK_SEC, 3), "p": []}); next_frame_tick += REPLAY_FRAME_TICKS
            if next_frame_tick == tick:
                frames.append({"t": round(tick * TICK_SEC, 3), "p": _replay_positions(agents, tick, cell_size)})
                next_frame_tick += REPLAY_FRAME_TICKS
        tick += 1
    distances = [a["distance"] for a in agents]
    travel_times = [a["movement"] for a in agents]
    wait_times = [a["wait"] for a in agents]
    metrics = {
        "meanTravelDistanceM": float(np.mean(distances)), "stdTravelDistanceM": float(np.std(distances)),
        "meanTravelTimeSec": float(np.mean(travel_times)), "stdTravelTimeSec": float(np.std(travel_times)),
        "meanCongestionWaitSec": float(np.mean(wait_times)), "stdCongestionWaitSec": float(np.std(wait_times)),
        "completedVisitors": float(finished),
    }
    for artwork_id in artwork_ids:
        metrics[f"visitRate_{artwork_id}"] = len(views[artwork_id]) / max(1, len(profiles))
        metrics[f"meanStaySec_{artwork_id}"] = float(np.mean(views[artwork_id])) if views[artwork_id] else 0.0
    heatmap = {"rows": rows, "cols": cols, "cellSizeM": cell_size,
               "counts": heat.reshape(-1).astype(int).tolist()}
    sample_paths = [{"agentId": a["id"], "arrivalSec": round(a["profile"]["arrival"], 3),
                     "cells": [[int(r), int(c)] for r, c in a["path"]]} for a in agents[:3]]
    result = {"metrics": metrics, "heatmap": heatmap, "paths": {"repeatId": repeat_id, "samplePaths": sample_paths}}
    if frames is not None and (not frames or frames[-1]["p"]):
        # Everyone has left by now: close the replay with an empty room on the next 1 s step.
        frames.append({"t": round(next_frame_tick * TICK_SEC, 3), "p": []})
    if frames is not None:
        result["replay"] = {"version": 1, "layoutId": layout["layoutId"], "repetition": repeat_id,
                            "tickSec": REPLAY_FRAME_TICKS * TICK_SEC, "agentCount": len(agents),
                            "durationSec": frames[-1]["t"] if frames else 0.0, "frames": frames}
    return result


def run_comparison(snapshot: dict, params: dict,
                   report_progress: Callable[[str, int, int], None] | None = None,
                   record_replay: bool = False) -> dict[str, dict]:
    """Compute two layouts from one immutable input snapshot with identical profiles."""
    layout_results: dict[str, dict] = {}
    layouts = sorted(snapshot["layouts"], key=lambda item: item["layoutId"])
    # One shared draw per repeat, independent of targets present in either layout.
    profiles_by_repeat = [_make_profiles(params, sorted(a["id"] for a in snapshot["artworks"]), r)
                          for r in range(params["repetitions"])]
    for layout_index, layout in enumerate(layouts):
        repeat_results = []
        for repeat_id in range(params["repetitions"]):
            def progress(done: int):
                if report_progress:
                    report_progress(layout["layoutId"], (layout_index * params["repetitions"] + repeat_id) * params["visitorCount"] + done,
                                    params["repetitions"] * params["visitorCount"] * len(layouts))
            repeat_results.append(_simulate_repeat(snapshot, layout, params, repeat_id, progress, profiles_by_repeat[repeat_id],
                                                   record_replay=record_replay and repeat_id == 0))
        metric_keys = sorted(repeat_results[0]["metrics"])
        metrics = {}
        for key in metric_keys:
            values = [result["metrics"][key] for result in repeat_results]
            metrics[key] = float(np.mean(values))
            # Spread across repetitions for each measured value. A per-repeat spread (std*) is
            # already a dispersion, so its own repeat-to-repeat spread is not reported.
            if not key.startswith("std"):
                metrics[f"std_{key}"] = float(np.std(values))
        # Average heatmap counts across repetitions; retain decimals as expected values.
        heatmaps = [result["heatmap"] for result in repeat_results]
        avg_counts = np.mean([h["counts"] for h in heatmaps], axis=0).round(4).tolist()
        heatmap = {**heatmaps[0], "counts": avg_counts}
        path_artifact = {"repeatPaths": [result["paths"] for result in repeat_results]}
        layout_results[layout["layoutId"]] = {"metrics": metrics, "heatmap": heatmap, "paths": path_artifact}
        if "replay" in repeat_results[0]:
            layout_results[layout["layoutId"]]["replay"] = repeat_results[0]["replay"]
    return layout_results
