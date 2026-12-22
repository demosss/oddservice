"""stage5 ooa register and alignment

Revision ID: 5f0a9c2d7b41
Revises: d4ad92d368ea
Create Date: 2026-12-22 23:05:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "5f0a9c2d7b41"
down_revision: str | None = "d4ad92d368ea"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "ooa_assessments",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pair_id", sa.Integer(), nullable=False),
        sa.Column("event_text", sa.Text(), nullable=False),
        sa.Column("control_config", sa.String(length=50), nullable=False),
        sa.Column("ksr_calc", sa.Text(), nullable=False),
        sa.Column("ksr_sec", sa.Float(), nullable=True),
        sa.Column("mvr_sec", sa.Float(), nullable=True),
        sa.Column("delta_sec", sa.Float(), nullable=True),
        sa.Column("transfer_time_sec", sa.Float(), nullable=True),
        sa.Column("ooa", sa.Boolean(), nullable=False),
        sa.Column("mode", sa.String(length=20), nullable=False),
        sa.Column("v_lim", sa.Float(), nullable=True),
        sa.Column("inputs", sa.JSON(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["pair_id"], ["boundary_pairs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("pair_id", name="uq_ooa_assessment_pair"),
    )
    with op.batch_alter_table("ooa_assessments", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_ooa_assessments_pair_id"), ["pair_id"], unique=False
        )

    op.create_table(
        "boundary_register",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pair_id", sa.Integer(), nullable=False),
        sa.Column("attribute_code", sa.String(length=100), nullable=False),
        sa.Column("condition_operator", sa.String(length=10), nullable=False),
        sa.Column("theta_star", sa.Float(), nullable=True),
        sa.Column("k_star", sa.String(length=20), nullable=True),
        sa.Column("boundary_class", sa.String(length=20), nullable=False),
        sa.Column("buffer_beta", sa.Float(), nullable=True),
        sa.Column("theta_pred", sa.Float(), nullable=True),
        sa.Column("hysteresis_h", sa.Float(), nullable=True),
        sa.Column("theta_return", sa.Float(), nullable=True),
        sa.Column("strategy", sa.String(length=100), nullable=False),
        sa.Column("control_method", sa.Text(), nullable=False),
        sa.Column("measure", sa.Text(), nullable=False),
        sa.Column("observability_ok", sa.Boolean(), nullable=False),
        sa.Column("traceability", sa.JSON(), nullable=False),
        sa.Column("unit", sa.String(length=50), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["pair_id"], ["boundary_pairs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "pair_id",
            "attribute_code",
            "condition_operator",
            name="uq_boundary_register_entry",
        ),
    )
    with op.batch_alter_table("boundary_register", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_boundary_register_pair_id"), ["pair_id"], unique=False
        )

    op.create_table(
        "fo_alignment",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("pair_id", sa.Integer(), nullable=False),
        sa.Column("fo_mode", sa.String(length=20), nullable=False),
        sa.Column("boundary_mode", sa.String(length=20), nullable=False),
        sa.Column("discrepancy", sa.Text(), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("conditions", sa.Text(), nullable=False),
        sa.Column("target_stage", sa.String(length=50), nullable=False),
        sa.Column("done", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["pair_id"], ["boundary_pairs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("pair_id", name="uq_fo_alignment_pair"),
    )
    with op.batch_alter_table("fo_alignment", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_fo_alignment_pair_id"), ["pair_id"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("fo_alignment", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_fo_alignment_pair_id"))
    op.drop_table("fo_alignment")
    with op.batch_alter_table("boundary_register", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_boundary_register_pair_id"))
    op.drop_table("boundary_register")
    with op.batch_alter_table("ooa_assessments", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_ooa_assessments_pair_id"))
    op.drop_table("ooa_assessments")
