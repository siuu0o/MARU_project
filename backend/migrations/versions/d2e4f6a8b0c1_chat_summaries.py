"""chat summaries (ADR-0015) and the summary a final-layout report uses

Revision ID: d2e4f6a8b0c1
Revises: c0a1f2e3d4b5
Create Date: 2026-12-19 23:00:00

Adds one table and one nullable column; no existing row changes. Downgrade drops both: made
summaries are lost, requests and their reports stay.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd2e4f6a8b0c1'
down_revision: Union[str, Sequence[str], None] = 'c0a1f2e3d4b5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('chat_summaries',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('exhibition_id', sa.String(length=36), nullable=False),
    sa.Column('requested_by', sa.String(length=36), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('source', sa.String(length=4), nullable=True),
    sa.Column('summary', sa.Text(), nullable=False),
    sa.Column('highlights_json', sa.Text(), nullable=False),
    sa.Column('concerns_json', sa.Text(), nullable=False),
    sa.Column('message_count', sa.Integer(), nullable=False),
    sa.Column('participant_count', sa.Integer(), nullable=False),
    sa.Column('up_to_seq', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('generated_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['exhibition_id'], ['exhibitions.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['requested_by'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    for column in ('exhibition_id', 'status', 'created_at'):
        op.create_index(op.f(f'ix_chat_summaries_{column}'), 'chat_summaries', [column], unique=False)
    op.add_column('final_request_reports', sa.Column('chat_summary_id', sa.String(length=36), nullable=True))


def downgrade() -> None:
    op.drop_column('final_request_reports', 'chat_summary_id')
    for column in ('created_at', 'status', 'exhibition_id'):
        op.drop_index(op.f(f'ix_chat_summaries_{column}'), table_name='chat_summaries')
    op.drop_table('chat_summaries')
