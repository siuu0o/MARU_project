"""artwork description (ADR-0009) and approve artworks awaiting per-artwork review

Revision ID: b9d3e5f7a1c2
Revises: e8b2f6a1c3d4
Create Date: 2026-12-19 13:00:00

ADR-0009 adds an optional 400-character description to every artwork (stored as "" when empty).
The product dropped per-artwork approval (the review UI is gone), so artworks still pending or
rejected could never be approved again; they would stay hidden from visitors and block publishing.
This marks them approved and clears their review note. The review columns stay for contract
compatibility. Downgrade drops the description column only; the approvals are not reverted.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b9d3e5f7a1c2'
down_revision: Union[str, Sequence[str], None] = 'e8b2f6a1c3d4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('artworks') as batch:
        batch.add_column(sa.Column('description', sa.String(length=400), nullable=False, server_default=''))
    op.execute("UPDATE artworks SET review_status = 'approved', review_note = NULL WHERE review_status <> 'approved'")


def downgrade() -> None:
    with op.batch_alter_table('artworks') as batch:
        batch.drop_column('description')
