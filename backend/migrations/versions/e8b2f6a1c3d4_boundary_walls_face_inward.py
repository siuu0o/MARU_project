"""boundary walls and their artworks face into the room

Revision ID: e8b2f6a1c3d4
Revises: c41d8e7a9f12
Create Date: 2026-11-29 21:00:00

Exhibitions created before this revision got frontSign -1 on the east and south boundary walls,
so frontSign * n (n = (-tz, tx), master plan §5.3) pointed out of the room. Paintings placed with
the 2D default side = frontSign therefore faced the outer face, and the simulation found no viewing
cells for them. Boundary walls have no exhibition space behind them, so this sets every boundary
wall's frontSign to the inward sign and flips outward-facing wall placements on boundary walls.
Interior walls are not touched. Placement versions are kept (data correction, not an edit).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e8b2f6a1c3d4'
down_revision: Union[str, Sequence[str], None] = 'c41d8e7a9f12'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def inward_sign(x1, z1, x2, z2, width, depth):
    length = ((x2 - x1) ** 2 + (z2 - z1) ** 2) ** 0.5 or 1.0
    nx, nz = -(z2 - z1) / length, (x2 - x1) / length
    mx, mz = (x1 + x2) / 2 + nx * 0.01, (z1 + z2) / 2 + nz * 0.01
    return 1 if 0 < mx < width and 0 < mz < depth else -1


def upgrade() -> None:
    bind = op.get_bind()
    walls = bind.execute(sa.text(
        "SELECT w.id, w.x1_m, w.z1_m, w.x2_m, w.z2_m, w.front_sign, e.width_m, e.depth_m "
        "FROM walls w JOIN exhibitions e ON e.id = w.exhibition_id WHERE w.is_boundary = 1")).fetchall()
    for wall_id, x1, z1, x2, z2, front, width, depth in walls:
        inward = inward_sign(x1, z1, x2, z2, width, depth)
        if front != inward:
            bind.execute(sa.text("UPDATE walls SET front_sign = :s WHERE id = :id"), {"s": inward, "id": wall_id})
        bind.execute(sa.text("UPDATE placements SET side = :s WHERE wall_id = :id AND mode = 'wall' AND side != :s"),
                     {"s": inward, "id": wall_id})


def downgrade() -> None:
    # Data correction only; the previous outward values carried no meaning and are not restored.
    pass
