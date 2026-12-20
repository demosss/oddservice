"""document processing state and extracted text cache

Revision ID: c3a1b2d4e5f6
Revises: 8f4b2c1d9e7a
Create Date: 2026-12-21 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = 'c3a1b2d4e5f6'
down_revision: str | None = '8f4b2c1d9e7a'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        'normative_documents',
        sa.Column(
            'processing_status',
            sa.String(length=20),
            nullable=False,
            server_default='not_started',
        ),
    )
    op.add_column(
        'normative_documents',
        sa.Column(
            'processing_message',
            sa.Text(),
            nullable=False,
            server_default='',
        ),
    )
    op.add_column(
        'normative_documents',
        sa.Column('extracted_text_path', sa.String(length=500), nullable=True),
    )


def downgrade() -> None:
    with op.batch_alter_table('normative_documents') as batch_op:
        batch_op.drop_column('extracted_text_path')
        batch_op.drop_column('processing_message')
        batch_op.drop_column('processing_status')
