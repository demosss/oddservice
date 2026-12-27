"""stage 4 function expert assessment

Revision ID: c4e8a1b6d9f2
Revises: b1c2d3e4f5a6
Create Date: 2026-12-27 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c4e8a1b6d9f2"
down_revision: str | None = "b1c2d3e4f5a6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("expert_rounds", schema=None) as batch_op:
        batch_op.add_column(sa.Column("function_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("parameter_codes", sa.JSON(), nullable=True))
        batch_op.create_foreign_key(
            "fk_expert_rounds_function_id_functions",
            "functions",
            ["function_id"],
            ["id"],
            ondelete="CASCADE",
        )
        batch_op.create_index(
            batch_op.f("ix_expert_rounds_function_id"), ["function_id"], unique=False
        )

    op.create_table(
        "function_parameters",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("function_id", sa.Integer(), nullable=False),
        sa.Column("parameter_code", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["function_id"], ["functions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("function_id", "parameter_code", name="uq_function_parameter"),
    )
    with op.batch_alter_table("function_parameters", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_function_parameters_function_id"), ["function_id"], unique=False
        )

    op.create_table(
        "function_parameter_significance",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("function_id", sa.Integer(), nullable=False),
        sa.Column("parameter_code", sa.String(length=100), nullable=False),
        sa.Column("mean_score", sa.Float(), nullable=False),
        sa.Column("is_significant", sa.Boolean(), nullable=False),
        sa.Column("expert_round_id", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["function_id"], ["functions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["expert_round_id"], ["expert_rounds.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "function_id", "parameter_code", name="uq_function_parameter_significance"
        ),
    )
    with op.batch_alter_table("function_parameter_significance", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_function_parameter_significance_function_id"),
            ["function_id"],
            unique=False,
        )
        batch_op.create_index(
            batch_op.f("ix_function_parameter_significance_expert_round_id"),
            ["expert_round_id"],
            unique=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("function_parameter_significance", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_function_parameter_significance_expert_round_id"))
        batch_op.drop_index(batch_op.f("ix_function_parameter_significance_function_id"))
    op.drop_table("function_parameter_significance")

    with op.batch_alter_table("function_parameters", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_function_parameters_function_id"))
    op.drop_table("function_parameters")

    with op.batch_alter_table("expert_rounds", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_expert_rounds_function_id"))
        batch_op.drop_constraint("fk_expert_rounds_function_id_functions", type_="foreignkey")
        batch_op.drop_column("parameter_codes")
        batch_op.drop_column("function_id")
