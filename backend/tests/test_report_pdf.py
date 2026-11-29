"""ADR-0005 layout report PDF: permissions, simulation section, errors, plan geometry."""
import json
import re
from uuid import uuid4

from app.models import Artwork, Asset, Exhibition, Member, Placement, SimulationResult, SimulationRun, utcnow
from app.services.report_pdf import _floor_corners, build_layout_report
from contract_support import validate_response
from test_api import test_client, register, create_exhibition  # noqa: F401

CP = "/api/layouts/{id}/report.pdf"


def pages(pdf: bytes) -> int:
    return len(re.findall(rb"/Type\s*/Page[^s]", pdf))


def seed(factory, ex, client, run_status="completed", with_result=True):
    art_wall, art_floor, run_id = str(uuid4()), str(uuid4()), str(uuid4())
    with factory() as db:
        for art, kind in ((art_wall, "painting"), (art_floor, "sculpture")):
            asset = str(uuid4())
            db.add(Asset(id=asset, exhibition_id=ex["id"], object_key=f"assets/{asset}", filename="f", mime_type="image/png",
                         size_bytes=10, purpose="artwork", status="ready"))
            db.add(Artwork(id=art, exhibition_id=ex["id"], title=f"한글 작품 {kind}", kind=kind, asset_id=asset))
        db.add(Placement(id=str(uuid4()), layout_id=ex["layoutId"], artwork_id=art_wall, mode="wall", wall_id=f"{ex['id']}-north",
                         offset_m=3.25, center_y_m=1.5, side=1, width_m=1.2, height_m=.8, depth_m=.03, rotation_deg=0, version=1))
        db.add(Placement(id=str(uuid4()), layout_id=ex["layoutId"], artwork_id=art_floor, mode="floor", x_m=6, z_m=4,
                         width_m=.8, height_m=1.3, depth_m=.8, rotation_deg=30, version=1))
        db.add(SimulationRun(id=run_id, exhibition_id=ex["id"], requested_by=client.get("/api/auth/me").json()["id"],
                             input_snapshot_json="{}", params_json=json.dumps({"visitorCount": 100, "repetitions": 10, "seed": 42,
                             "cellSizeM": .5, "minStaySec": 30, "maxStaySec": 70, "arrivalsPerHour": 60}),
                             engine_version="maru-a-star-1.2.0", status=run_status, progress=1, created_at=utcnow()))
        if with_result:
            counts = [0] * (16 * 24); counts[100] = 5; counts[101] = 2
            db.add(SimulationResult(id=str(uuid4()), run_id=run_id, layout_id=ex["layoutId"],
                                    metrics_json=json.dumps({"meanTravelDistanceM": 20.5, "std_meanTravelDistanceM": 1.2,
                                                             "completedVisitors": 100, f"visitRate_{art_wall}": .9,
                                                             f"meanStaySec_{art_wall}": 40.0, f"visitRate_{art_floor}": .8,
                                                             f"meanStaySec_{art_floor}": 38.0}),
                                    heatmap_json=json.dumps({"rows": 16, "cols": 24, "cellSizeM": .5, "counts": counts}), path_json="{}"))
        db.commit()
    return run_id


def test_report_pdf_with_and_without_simulation(test_client):
    client, factory = test_client
    ex = create_exhibition(client, register(client, "pdf-owner@example.com", "Owner"))
    run_id = seed(factory, ex, client)
    with factory() as db:
        before = (db.get(Exhibition, ex["id"]).final_layout_id, db.get(Exhibition, ex["id"]).version)
    path = f"/api/layouts/{ex['layoutId']}/report.pdf"
    r = client.get(path)
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and r.headers["content-type"] == "application/pdf"
    assert r.headers["content-disposition"] == f'attachment; filename="maru-layout-{ex["layoutId"]}.pdf"'
    validate_response(r, CP, "get")
    with_sim = client.get(path, params={"runId": run_id})
    assert with_sim.status_code == 200 and pages(with_sim.content) > pages(r.content)
    with factory() as db:   # read-only: finalLayout and exhibition version untouched
        assert (db.get(Exhibition, ex["id"]).final_layout_id, db.get(Exhibition, ex["id"]).version) == before


def test_report_pdf_errors_and_permissions(test_client):
    client, factory = test_client
    ex = create_exhibition(client, register(client, "pdf-owner2@example.com", "Owner"))
    path = f"/api/layouts/{ex['layoutId']}/report.pdf"
    queued = seed(factory, ex, client, run_status="queued", with_result=False)
    r = client.get(path, params={"runId": queued})
    assert r.status_code == 409 and r.json()["error"]["code"] == "RESULTS_NOT_READY"; validate_response(r, CP, "get")
    other_layout_only = seed(factory, ex, client, with_result=False)
    r = client.get(path, params={"runId": other_layout_only}); assert r.status_code == 404; validate_response(r, CP, "get")
    r = client.get(path, params={"runId": str(uuid4())}); assert r.status_code == 404
    r = client.get(path, params={"runId": ""}); assert r.status_code == 422; validate_response(r, CP, "get")
    viewer_csrf = register(client, "pdf-viewer@example.com", "Viewer")
    viewer = client.get("/api/auth/me").json()["id"]
    with factory() as db:
        db.add(Member(id=str(uuid4()), exhibition_id=ex["id"], user_id=viewer, role="view")); db.commit()
    assert client.get(path).status_code == 200          # view role may read reports
    register(client, "pdf-stranger@example.com", "Stranger")
    r = client.get(path); assert r.status_code == 404; validate_response(r, CP, "get")
    client.cookies.clear()
    assert client.get(path).status_code == 401


def test_floor_footprint_rotation_matches_editor():
    p = {"xM": 6, "zM": 4, "widthM": 2, "depthM": 1, "rotationDeg": 0}
    assert sorted(_floor_corners(p)) == sorted([(5, 3.5), (7, 3.5), (7, 4.5), (5, 4.5)])
    rotated = _floor_corners({**p, "rotationDeg": 90})
    xs, zs = [round(x, 6) for x, _ in rotated], [round(z, 6) for _, z in rotated]
    assert (min(xs), max(xs), min(zs), max(zs)) == (5.5, 6.5, 3, 5)   # extents swap at 90°


def test_empty_layout_still_renders():
    geometry = {"geometryVersion": 1, "widthM": 12, "depthM": 8, "doors": [],
                "walls": [{"id": "n", "p1": {"xM": 0, "zM": 0}, "p2": {"xM": 12, "zM": 0}, "thicknessM": .1, "isBoundary": True}]}
    pdf = build_layout_report(exhibition_title="빈 전시", layout={"name": "A안", "version": 1}, geometry=geometry, rows=[])
    assert pdf.startswith(b"%PDF") and pages(pdf) == 2
