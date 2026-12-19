"""final-layout approval requests (ADR-0010) and their summary reports (ADR-0011)

Revision ID: c0a1f2e3d4b5
Revises: b9d3e5f7a1c2
Create Date: 2026-12-19 18:00:00

Adds two tables only; no existing row changes. Downgrade drops both tables: the request history
is lost, the exhibitions' final layout values stay as they are.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c0a1f2e3d4b5'
down_revision: Union[str, Sequence[str], None] = 'b9d3e5f7a1c2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('final_layout_requests',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('exhibition_id', sa.String(length=36), nullable=False),
    sa.Column('layout_id', sa.String(length=36), nullable=False),
    sa.Column('layout_name', sa.String(length=80), nullable=False),
    sa.Column('layout_version', sa.Integer(), nullable=False),
    sa.Column('requested_by', sa.String(length=36), nullable=False),
    sa.Column('message', sa.String(length=300), nullable=False),
    sa.Column('status', sa.String(length=12), nullable=False),
    sa.Column('decision_note', sa.String(length=300), nullable=True),
    sa.Column('decided_by', sa.String(length=36), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('decided_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['exhibition_id'], ['exhibitions.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['requested_by'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    for column in ('exhibition_id', 'layout_id', 'requested_by', 'status', 'created_at'):
        op.create_index(op.f(f'ix_final_layout_requests_{column}'), 'final_layout_requests', [column], unique=False)
    op.create_table('final_request_reports',
    sa.Column('request_id', sa.String(length=36), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('source', sa.String(length=4), nullable=True),
    sa.Column('summary', sa.Text(), nullable=False),
    sa.Column('highlights_json', sa.Text(), nullable=False),
    sa.Column('concerns_json', sa.Text(), nullable=False),
    sa.Column('facts_json', sa.Text(), nullable=True),
    sa.Column('include_chat', sa.Boolean(), nullable=False),
    sa.Column('regenerations', sa.Integer(), nullable=False),
    sa.Column('queued_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('generated_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['request_id'], ['final_layout_requests.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('request_id')
    )
    op.create_index(op.f('ix_final_request_reports_status'), 'final_request_reports', ['status'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_final_request_reports_status'), table_name='final_request_reports')
    op.drop_table('final_request_reports')
    for column in ('created_at', 'status', 'requested_by', 'layout_id', 'exhibition_id'):
        op.drop_index(op.f(f'ix_final_layout_requests_{column}'), table_name='final_layout_requests')
    op.drop_table('final_layout_requests')
