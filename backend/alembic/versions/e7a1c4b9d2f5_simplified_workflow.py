"""simplified workflow relations and criterion details

Revision ID: e7a1c4b9d2f5
Revises: d5f9b2c7e1a3
Create Date: 2026-12-28 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e7a1c4b9d2f5"
down_revision: str | None = "d5f9b2c7e1a3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("system_elements") as batch_op:
        batch_op.add_column(sa.Column("parent_id", sa.Integer(), nullable=True))
        batch_op.create_index("ix_system_elements_parent_id", ["parent_id"], unique=False)
        batch_op.create_foreign_key(
            "fk_system_elements_parent_id",
            "system_elements",
            ["parent_id"],
            ["id"],
            ondelete="SET NULL",
        )

    with op.batch_alter_table("functions") as batch_op:
        batch_op.add_column(sa.Column("system_id", sa.Integer(), nullable=True))
        batch_op.create_index("ix_functions_system_id", ["system_id"], unique=False)
        batch_op.create_foreign_key(
            "fk_functions_system_id",
            "system_elements",
            ["system_id"],
            ["id"],
            ondelete="SET NULL",
        )

    with op.batch_alter_table("boundary_attributes") as batch_op:
        batch_op.add_column(
            sa.Column("criterion_details", sa.JSON(), nullable=False, server_default="{}")
        )


def downgrade() -> None:
    with op.batch_alter_table("boundary_attributes") as batch_op:
        batch_op.drop_column("criterion_details")

    with op.batch_alter_table("functions") as batch_op:
        batch_op.drop_constraint("fk_functions_system_id", type_="foreignkey")
        batch_op.drop_index("ix_functions_system_id")
        batch_op.drop_column("system_id")

    with op.batch_alter_table("system_elements") as batch_op:
        batch_op.drop_constraint("fk_system_elements_parent_id", type_="foreignkey")
        batch_op.drop_index("ix_system_elements_parent_id")
        batch_op.drop_column("parent_id")
