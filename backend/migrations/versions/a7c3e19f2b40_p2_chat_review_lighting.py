"""P2 chat messages, artwork review state, layout lighting (ADR-0006)

Revision ID: a7c3e19f2b40
Revises: 949928de1d74
Create Date: 2026-11-29 16:30:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a7c3e19f2b40'
down_revision: Union[str, Sequence[str], None] = '949928de1d74'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('chat_messages',
    sa.Column('seq', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('exhibition_id', sa.String(length=36), nullable=False),
    sa.Column('user_id', sa.String(length=36), nullable=False),
    sa.Column('body', sa.String(length=1000), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['exhibition_id'], ['exhibitions.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('seq'),
    sa.UniqueConstraint('id')
    )
    op.create_index(op.f('ix_chat_messages_exhibition_id'), 'chat_messages', ['exhibition_id'], unique=False)
    op.create_table('layout_lighting',
    sa.Column('layout_id', sa.String(length=36), nullable=False),
    sa.Column('settings_json', sa.Text(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['layout_id'], ['layouts.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('layout_id')
    )
    with op.batch_alter_table('artworks') as batch:
        # Existing artworks stay usable: they were never subject to review.
        batch.add_column(sa.Column('review_status', sa.String(length=20), nullable=False, server_default='approved'))
        batch.add_column(sa.Column('review_note', sa.String(length=300), nullable=True))
        batch.add_column(sa.Column('reviewed_by', sa.String(length=36), nullable=True))
        batch.add_column(sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('artworks') as batch:
        batch.drop_column('reviewed_at')
        batch.drop_column('reviewed_by')
        batch.drop_column('review_note')
        batch.drop_column('review_status')
    op.drop_table('layout_lighting')
    op.drop_index(op.f('ix_chat_messages_exhibition_id'), table_name='chat_messages')
    op.drop_table('chat_messages')
