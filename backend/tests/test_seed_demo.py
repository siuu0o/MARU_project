"""Demo layout coordinates are valid wall placements (the live API run validates them again)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import seed_demo_exhibition as demo  # noqa: E402

WALLS = [{"id": "n", "p1": {"xM": 0, "zM": 0}, "p2": {"xM": 12, "zM": 0}, "frontSign": 1},
         {"id": "e", "p1": {"xM": 12, "zM": 0}, "p2": {"xM": 12, "zM": 8}, "frontSign": 1},
         {"id": "s", "p1": {"xM": 12, "zM": 8}, "p2": {"xM": 0, "zM": 8}, "frontSign": 1},
         {"id": "w", "p1": {"xM": 0, "zM": 8}, "p2": {"xM": 0, "zM": 0}, "frontSign": 1}]


def spans(drafts):
    return sorted((d["wallId"], d["offsetM"] - d["widthM"] / 2, d["offsetM"] + d["widthM"] / 2) for d in drafts)


def test_both_layouts_place_every_painting_on_a_wall_without_overlap_or_door():
    door = (demo.wall_offset(WALLS[2], 6, 8) - 1, demo.wall_offset(WALLS[2], 6, 8) + 1)   # 2 m centred on the south wall
    assert door == (5.0, 7.0)
    for centres in (demo.CROWDED, demo.SPREAD):
        drafts = demo.placements_for(WALLS, centres)
        assert len(drafts) == len(demo.COLORS) == 8
        items = spans(drafts)
        for wall, lo, hi in items:
            length = 12 if wall in "ns" else 8
            assert 0 < lo and hi < length
            if wall == "s":
                assert hi <= door[0] or lo >= door[1]
        for (w1, _, hi1), (w2, lo2, _) in zip(items, items[1:]):
            assert w1 != w2 or hi1 < lo2


def test_crowded_layout_hugs_the_entrance_and_spread_uses_all_walls():
    crowded = demo.placements_for(WALLS, demo.CROWDED); spread = demo.placements_for(WALLS, demo.SPREAD)
    assert sum(d["wallId"] == "s" for d in crowded) == 6
    assert {d["wallId"] for d in spread} == {"n", "e", "s", "w"}


def test_generated_paintings_are_distinct_pngs():
    images = [demo.painting_png(i) for i in range(len(demo.COLORS))]
    assert all(img.startswith(b"\x89PNG\r\n\x1a\n") for img in images) and len(set(images)) == len(images)
