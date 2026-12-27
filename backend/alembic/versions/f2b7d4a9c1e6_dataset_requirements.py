"""dataset requirements and situation matrices

Revision ID: f2b7d4a9c1e6
Revises: e7a1c4b9d2f5
Create Date: 2026-12-28 18:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f2b7d4a9c1e6"
down_revision: str | None = "e7a1c4b9d2f5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("parameters") as batch_op:
        batch_op.add_column(
            sa.Column("use_in_situations", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch_op.add_column(
            sa.Column("dataset_granularity", sa.String(length=20), nullable=False, server_default="scene")
        )

    op.create_table(
        "dataset_specs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("function_id", sa.Integer(), nullable=False),
        sa.Column("taxonomy_name", sa.String(length=255), nullable=False),
        sa.Column("temporal_extent", sa.String(length=100), nullable=False),
        sa.Column("spatial_extent", sa.String(length=255), nullable=False),
        sa.Column("measurement_values", sa.JSON(), nullable=False),
        sa.Column("settings", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["function_id"], ["functions.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("function_id"),
    )
    op.create_index("ix_dataset_specs_function_id", "dataset_specs", ["function_id"])

    op.create_table(
        "dataset_object_classes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("function_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=100), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("geometry", sa.String(length=20), nullable=False),
        sa.Column("sotif_class", sa.String(length=50), nullable=False),
        sa.Column("p_star", sa.Float(), nullable=True),
        sa.Column("alpha", sa.Float(), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["function_id"], ["functions.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("function_id", "code", name="uq_dataset_object_class"),
    )
    op.create_index(
        "ix_dataset_object_classes_function_id", "dataset_object_classes", ["function_id"]
    )

    op.create_table(
        "dataset_situations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("function_id", sa.Integer(), nullable=False),
        sa.Column("phase_code", sa.String(length=50), nullable=False),
        sa.Column("signature", sa.String(length=64), nullable=False),
        sa.Column("code", sa.String(length=1000), nullable=False),
        sa.Column("values", sa.JSON(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("is_excluded", sa.Boolean(), nullable=False),
        sa.Column("exclusion_reason", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["function_id"], ["functions.id"], ondelete="CASCADE"),
        sa.UniqueConstraint(
            "function_id", "phase_code", "signature", name="uq_dataset_situation"
        ),
    )
    op.create_index("ix_dataset_situations_function_id", "dataset_situations", ["function_id"])

    op.create_table(
        "dataset_requirements",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("situation_id", sa.Integer(), nullable=False),
        sa.Column("object_class_id", sa.Integer(), nullable=False),
        sa.Column("base_sotif_class", sa.String(length=50), nullable=False),
        sa.Column("final_sotif_class", sa.String(length=50), nullable=False),
        sa.Column("applied_rules", sa.JSON(), nullable=False),
        sa.Column("p_star", sa.Float(), nullable=False),
        sa.Column("alpha", sa.Float(), nullable=False),
        sa.Column("n_min", sa.Integer(), nullable=False),
        sa.Column("n_train", sa.Integer(), nullable=False),
        sa.Column("g_min", sa.Integer(), nullable=False),
        sa.Column("g_train", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["situation_id"], ["dataset_situations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["object_class_id"], ["dataset_object_classes.id"], ondelete="CASCADE"
        ),
        sa.UniqueConstraint(
            "situation_id", "object_class_id", name="uq_dataset_requirement"
        ),
    )
    op.create_index(
        "ix_dataset_requirements_situation_id", "dataset_requirements", ["situation_id"]
    )
    op.create_index(
        "ix_dataset_requirements_object_class_id",
        "dataset_requirements",
        ["object_class_id"],
    )


def downgrade() -> None:
    op.drop_table("dataset_requirements")
    op.drop_table("dataset_situations")
    op.drop_table("dataset_object_classes")
    op.drop_table("dataset_specs")
    with op.batch_alter_table("parameters") as batch_op:
        batch_op.drop_column("dataset_granularity")
        batch_op.drop_column("use_in_situations")
