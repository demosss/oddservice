"""classification transport profile

Revision ID: 678cd3effcdb
Revises: b8caff7ce5b5
Create Date: 2026-12-20 11:35:19.571293
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = '678cd3effcdb'
down_revision: str | None = 'b8caff7ce5b5'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table('classifications', schema=None) as batch_op:
        batch_op.add_column(sa.Column('transport_profile_id', sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            'fk_classifications_transport_profile_id',
            'transport_profiles',
            ['transport_profile_id'],
            ['id'],
        )
        batch_op.create_index(
            batch_op.f('ix_classifications_transport_profile_id'),
            ['transport_profile_id'],
            unique=False,
        )
    op.execute(
        sa.text(
            'UPDATE classifications '
            'SET transport_profile_id = ('
            'SELECT projects.transport_profile_id FROM projects '
            'WHERE projects.id = classifications.project_id'
            ') '
            'WHERE transport_profile_id IS NULL'
        )
    )
    with op.batch_alter_table('classifications', schema=None) as batch_op:
        batch_op.alter_column('transport_profile_id', nullable=False)


def downgrade() -> None:
    with op.batch_alter_table('classifications', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_classifications_transport_profile_id'))
        batch_op.drop_constraint(
            'fk_classifications_transport_profile_id', type_='foreignkey'
        )
        batch_op.drop_column('transport_profile_id')
