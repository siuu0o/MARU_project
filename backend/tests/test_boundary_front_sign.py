"""Boundary walls face into the room: new exhibitions, the simulation, and the data migration."""
import sqlite3
from contextlib import closing

from app.simulation import engine
from app.simulation.engine import build_grid
from test_api import test_client, register, create_exhibition  # noqa: F401
from test_storage import alembic


def faces_inside(wall, sign, width, depth):
    dx, dz = wall["p2"]["xM"] - wall["p1"]["xM"], wall["p2"]["zM"] - wall["p1"]["zM"]
    length = (dx * dx + dz * dz) ** 0.5
    nx, nz = -dz / length * sign, dx / length * sign
    mx, mz = (wall["p1"]["xM"] + wall["p2"]["xM"]) / 2 + nx * .01, (wall["p1"]["zM"] + wall["p2"]["zM"]) / 2 + nz * .01
    return 0 < mx < width and 0 < mz < depth


def test_new_exhibition_boundary_walls_front_faces_the_room(test_client):
    client, _ = test_client
    ex = create_exhibition(client, register(client, "front@example.com", "Owner"))
    g = client.get(f"/api/exhibitions/{ex['id']}/geometry").json()
    walls = [w for w in g["walls"] if w["isBoundary"]]
    assert len(walls) == 4 and all(faces_inside(w, w["frontSign"], g["widthM"], g["depthM"]) for w in walls)


def test_paintings_on_all_four_default_walls_are_viewing_targets(test_client):
    client, _ = test_client
    ex = create_exhibition(client, register(client, "targets@example.com", "Owner"))
    g = client.get(f"/api/exhibitions/{ex['id']}/geometry").json()
    walls = [w for w in g["walls"] if w["isBoundary"]]
    placements = [{"artworkId": f"a-{w['id'][-5:]}", "mode": "wall", "wallId": w["id"], "offsetM": 3, "side": w["frontSign"],
                   "widthM": 1, "heightM": .8, "depthM": .03, "rotationDeg": 0} for w in walls]   # 2D default side = frontSign
    snapshot = {"exhibition": {"id": ex["id"], "widthM": g["widthM"], "depthM": g["depthM"], "geometryVersion": 1}, "geometry": g,
                "artworks": [{"id": p["artworkId"], "kind": "painting"} for p in placements],
                "layouts": [{"layoutId": "L", "version": 1, "placements": placements}]}
    blocked, _, _ = build_grid(snapshot, snapshot["layouts"][0], .5)
    targets = engine._artwork_targets(snapshot, snapshot["layouts"][0], blocked, .5)
    assert set(targets) == {p["artworkId"] for p in placements}


def test_migration_turns_old_boundary_walls_and_outward_paintings_inward(tmp_path):
    db = tmp_path / "old.db"
    alembic(db, "upgrade", "c41d8e7a9f12")
    with closing(sqlite3.connect(db)) as conn, conn:
        conn.execute("INSERT INTO users(id,email,name,password_hash,created_at) VALUES ('u','m@example.com','U','x',CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO exhibitions(id,owner_id,title,description,visibility,width_m,depth_m,version,geometry_version,created_at) VALUES ('ex','u','T','','private',12,8,1,1,CURRENT_TIMESTAMP)")
        conn.execute("INSERT INTO layouts(id,exhibition_id,name,version,created_at) VALUES ('lay','ex','A',3,CURRENT_TIMESTAMP)")
        old = [("n", 0, 0, 12, 0, 1, 1), ("e", 12, 0, 12, 8, -1, 1), ("s", 12, 8, 0, 8, -1, 1), ("w", 0, 8, 0, 0, 1, 1), ("in", 6, 2, 6, 6, -1, 0)]
        for wid, x1, z1, x2, z2, front, boundary in old:
            conn.execute("INSERT INTO walls(id,exhibition_id,x1_m,z1_m,x2_m,z2_m,height_m,thickness_m,is_boundary,front_sign) VALUES (?,?,?,?,?,?,3,0.12,?,?)",
                         (wid, "ex", x1, z1, x2, z2, boundary, front))
        conn.execute("INSERT INTO assets(id,exhibition_id,object_key,filename,mime_type,size_bytes,purpose,status) VALUES ('as','ex','k','a.png','image/png',1,'artwork','ready')")
        for art, wall, side in (("a-s", "s", -1), ("a-n", "n", 1), ("a-in", "in", -1), ("a-e", "e", 1)):
            conn.execute("INSERT INTO artworks(id,exhibition_id,title,kind,asset_id) VALUES (?,?,?,?,?)", (art, "ex", art, "painting", "as"))
            conn.execute("INSERT INTO placements(id,layout_id,artwork_id,mode,wall_id,offset_m,center_y_m,side,width_m,height_m,depth_m,rotation_deg,version) "
                         "VALUES (?,?,?,'wall',?,3,1.5,?,1,.8,.03,0,4)", (f"p-{art}", "lay", art, wall, side))
    alembic(db, "upgrade", "head")
    with closing(sqlite3.connect(db)) as conn:
        assert dict(conn.execute("SELECT id, front_sign FROM walls")) == {"n": 1, "e": 1, "s": 1, "w": 1, "in": -1}
        assert dict(conn.execute("SELECT artwork_id, side FROM placements")) == {"a-s": 1, "a-n": 1, "a-in": -1, "a-e": 1}
        assert {v for (v,) in conn.execute("SELECT version FROM placements")} == {4}   # data correction keeps versions
        assert conn.execute("SELECT version FROM layouts").fetchone()[0] == 3
