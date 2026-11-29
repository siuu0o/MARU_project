"""simulation replay storage (ADR-0007)

Revision ID: c41d8e7a9f12
Revises: a7c3e19f2b40
Create Date: 2026-11-29 19:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c41d8e7a9f12'
down_revision: Union[str, Sequence[str], None] = 'a7c3e19f2b40'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Nullable: results computed before replay support keep replay = null.
    with op.batch_alter_table('simulation_results') as batch:
        batch.add_column(sa.Column('replay_meta_json', sa.Text(), nullable=True))
        batch.add_column(sa.Column('replay_s3_key', sa.String(length=500), nullable=True))
        batch.add_column(sa.Column('replay_json', sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('simulation_results') as batch:
        batch.drop_column('replay_json')
        batch.drop_column('replay_s3_key')
        batch.drop_column('replay_meta_json')
