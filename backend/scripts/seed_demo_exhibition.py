"""Create the presentation demo exhibition through the real REST/WS API (no direct SQL).

Room 12 m x 8 m, a 2 m door in the middle of the bottom (south) wall, 8 paintings and two layouts:
  - "예시안": paintings bunched on the walls around the entrance (crowds near the door)
  - "A안":   the same paintings spread evenly over all four walls
Everything goes through the normal API (session, CSRF, upload -> S3 -> complete, WS edit lock,
placement PUT), so server validation applies and every response is checked against the contract.
Needs a configured private S3 bucket (EC2) or the local test object store.

Usage (on EC2, API on loopback):
  sudo bash -c 'set -a; . /etc/maru/maru.env; set +a; cd /opt/maru/backend; \
    PYTHONPATH=tools:. runuser -u maru --preserve-environment -- .venv/bin/python scripts/seed_demo_exhibition.py'
Options: --base-url, --email, --title. Password: env MARU_DEMO_PASSWORD; if the account is new and no
password is given, one is generated and printed once.
If an exhibition with the same title already exists for the account, nothing is created.
"""
from __future__ import annotations

import argparse
import io
import os
import secrets
import sys
from math import hypot
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from run_live_3d_placement_smoke import Probe  # noqa: E402  (contract-validating REST + WS client)

TITLE = "MARU 발표 데모 전시"
WIDTH, DEPTH = 12.0, 8.0
DOOR_WIDTH = 2.0
PAINTING = {"widthM": 1.0, "heightM": 0.8, "depthM": 0.03, "centerYM": 1.5, "rotationDeg": 0}
# Desired painting centres on the walls in room coordinates (x right, z down; §5).
CROWDED = [(1.0, 8), (2.4, 8), (3.8, 8), (8.2, 8), (9.6, 8), (11.0, 8), (0, 6.6), (12, 6.6)]
SPREAD = [(2.0, 0), (6.0, 0), (10.0, 0), (12, 2.5), (12, 5.5), (0, 2.5), (0, 5.5), (10.5, 8)]
COLORS = ["#c0392b", "#d35400", "#f1c40f", "#27ae60", "#16a085", "#2980b9", "#8e44ad", "#7f8c8d"]


def painting_png(index: int) -> bytes:
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (480, 384), COLORS[index])
    draw = ImageDraw.Draw(img)
    draw.rectangle([24, 24, 455, 359], outline="white", width=10)
    draw.text((210, 170), f"{index + 1}", fill="white", font_size=72)
    out = io.BytesIO(); img.save(out, "PNG")
    return out.getvalue()


def wall_offset(wall: dict, x: float, z: float) -> float | None:
    """Offset along the wall for a centre point lying on it, or None if the point is not on this wall."""
    (x1, z1), (x2, z2) = (wall["p1"]["xM"], wall["p1"]["zM"]), (wall["p2"]["xM"], wall["p2"]["zM"])
    length = hypot(x2 - x1, z2 - z1)
    tx, tz = (x2 - x1) / length, (z2 - z1) / length
    along = (x - x1) * tx + (z - z1) * tz
    across = abs((x - x1) * -tz + (z - z1) * tx)
    return round(along, 2) if across < 1e-6 and 0 < along < length else None


def placements_for(walls: list[dict], centres: list[tuple[float, float]]) -> list[dict]:
    drafts = []
    for x, z in centres:
        wall = next(w for w in walls if wall_offset(w, x, z) is not None)
        drafts.append({"mode": "wall", "wallId": wall["id"], "offsetM": wall_offset(wall, x, z),
                       "side": wall["frontSign"], **PAINTING})
    return drafts


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--email", default="maru-demo@example.com")
    parser.add_argument("--title", default=TITLE)
    args = parser.parse_args(argv)
    password, generated = os.environ.get("MARU_DEMO_PASSWORD"), False

    p = Probe(args.base_url)
    login = p.client.post("/api/auth/login", json={"email": args.email, "password": password or "-"})
    if login.status_code != 200:
        if password is None:
            password, generated = secrets.token_urlsafe(12), True
        reg = p.client.post("/api/auth/register", json={"email": args.email, "password": password, "name": "MARU 데모"})
        if reg.status_code == 409:
            print("이 계정은 이미 있습니다. MARU_DEMO_PASSWORD 환경변수로 비밀번호를 주고 다시 실행하세요.", file=sys.stderr)
            return 2
        assert reg.status_code == 201, reg.text
    p.client.headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in p.client.cookies.items())
    p.headers = h = {"X-CSRF-Token": p.request("GET", "/api/auth/csrf")["csrfToken"]}

    me = p.request("GET", "/api/auth/me")["id"]
    # Probe cannot match query strings to contract paths, so list "mine" directly (owner filter as a safeguard).
    mine = p.client.get("/api/exhibitions", params={"scope": "mine"})
    assert mine.status_code == 200, mine.text
    existing = [e for e in mine.json()["items"] if e["title"] == args.title and e["ownerId"] == me]
    if existing:
        print(f"이미 같은 이름의 전시가 있어 새로 만들지 않았습니다: {existing[0]['id']} ({args.title})")
        return 0

    ex = p.request("POST", "/api/exhibitions", 201, {"title": args.title, "description": "입구 혼잡(예시안)과 분산 배치(A안)를 비교하는 발표용 데모",
                                                    "widthM": WIDTH, "depthM": DEPTH}, h)
    p.exhibition = ex["id"]
    geometry = p.request("GET", f"/api/exhibitions/{ex['id']}/geometry")
    south = next(w for w in geometry["walls"] if w["isBoundary"] and w["p1"]["zM"] == DEPTH and w["p2"]["zM"] == DEPTH)
    door_offset = round(wall_offset(south, WIDTH / 2, DEPTH) - DOOR_WIDTH / 2, 2)
    doors = [{**geometry["doors"][0], "wallId": south["id"], "offsetM": door_offset, "widthM": DOOR_WIDTH, "role": "both"}]
    geometry = p.request("PUT", f"/api/exhibitions/{ex['id']}/geometry", 200, {
        "expectedVersion": geometry["geometryVersion"], "widthM": WIDTH, "depthM": DEPTH,
        "walls": geometry["walls"], "doors": doors}, h)

    artworks = []
    with httpx.Client(timeout=30, trust_env=False) as storage:
        for i in range(len(COLORS)):
            data = painting_png(i)
            ticket = p.request("POST", "/api/assets/uploads", 201, {"exhibitionId": ex["id"], "purpose": "artwork",
                               "filename": f"demo-{i + 1}.png", "mimeType": "image/png", "sizeBytes": len(data)}, h)
            assert storage.put(ticket["uploadUrl"], content=data, headers=ticket["requiredHeaders"]).status_code == 200
            p.request("POST", f"/api/assets/{ticket['assetId']}/complete", 200, {"sizeBytes": len(data)}, h)
            artworks.append(p.request("POST", f"/api/exhibitions/{ex['id']}/artworks", 201,
                                      {"title": f"작품 {i + 1}", "kind": "painting", "assetId": ticket["assetId"]}, h))

    crowded_id = ex["layoutId"]
    p.request("PATCH", f"/api/layouts/{crowded_id}", 200, {"name": "예시안"}, h)
    spread_id = p.request("POST", f"/api/exhibitions/{ex['id']}/layouts", 201, {"name": "A안", "empty": True}, h)["id"]
    for layout_id, centres in ((crowded_id, CROWDED), (spread_id, SPREAD)):
        for art, draft in zip(artworks, placements_for(geometry["walls"], centres)):
            p.save(layout_id, art["id"], draft, 0)

    print(f"데모 전시를 만들었습니다: {ex['id']} ({args.title})")
    print(f"  시안: 예시안 {crowded_id} / A안 {spread_id}, 작품 {len(artworks)}점, 입구 아래쪽 벽 가운데 {DOOR_WIDTH} m")
    print(f"  로그인: {args.email}" + (f" / 비밀번호 {password} (새로 만든 계정 — 지금만 표시됩니다)" if generated else ""))
    print("  다음: 시뮬레이션 화면에서 예시안과 A안을 골라 비교 실행")
    print("  발표 권장값: 관람객 80명, 시간당 입장 240명, 감상 20~40초 (600명/시간 이상은 전시장이 포화되어 계산이 오래 걸림)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
