"""empty transport profiles by default and env-only llm settings

Revision ID: 8f4b2c1d9e7a
Revises: 42c0875d1b70
Create Date: 2026-12-21 00:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = '8f4b2c1d9e7a'
down_revision: str | None = '42c0875d1b70'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "DELETE FROM transport_profiles "
        "WHERE is_builtin = TRUE "
        "AND id NOT IN (SELECT transport_profile_id FROM projects) "
        "AND id NOT IN (SELECT transport_profile_id FROM classifications)"
    )
    op.execute("UPDATE transport_profiles SET is_builtin = FALSE WHERE is_builtin = TRUE")
    op.drop_table('llm_settings')


def downgrade() -> None:
    op.create_table(
        'llm_settings',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('endpoint', sa.String(length=500), nullable=False),
        sa.Column('api_key', sa.String(length=1000), nullable=False),
        sa.Column('model', sa.String(length=255), nullable=False),
        sa.Column('temperature', sa.Float(), nullable=False),
        sa.Column('timeout_seconds', sa.Float(), nullable=False),
        sa.Column('updated_by_id', sa.Integer(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['updated_by_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
