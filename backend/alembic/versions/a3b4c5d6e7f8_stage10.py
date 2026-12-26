"""stage10 safety argument and approval

Revision ID: a3b4c5d6e7f8
Revises: f5c8d3a1b2e4
Create Date: 2026-12-25 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a3b4c5d6e7f8"
down_revision: str | None = "f5c8d3a1b2e4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "argument_nodes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("node_type", sa.String(length=20), nullable=False),
        sa.Column("statement", sa.Text(), nullable=False),
        sa.Column("level", sa.Integer(), nullable=False),
        sa.Column("supported_by", sa.JSON(), nullable=False),
        sa.Column("in_context_of", sa.JSON(), nullable=False),
        sa.Column("aggregation", sa.String(length=20), nullable=False),
        sa.Column("confidence", sa.Float(), nullable=True),
        sa.Column("confidence_justification", sa.Text(), nullable=False),
        sa.Column("evidence_class", sa.String(length=10), nullable=True),
        sa.Column("evidence_ref", sa.JSON(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "code", name="uq_argument_node_code"),
    )
    with op.batch_alter_table("argument_nodes", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_argument_nodes_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "evidence_items",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("evidence_class", sa.String(length=10), nullable=False),
        sa.Column("source_stage", sa.String(length=20), nullable=False),
        sa.Column("source_form", sa.String(length=50), nullable=False),
        sa.Column("source_ref", sa.JSON(), nullable=True),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("confidence_justification", sa.Text(), nullable=False),
        sa.Column("depends_on", sa.JSON(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("evidence_items", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_evidence_items_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "gap_justifications",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("gap_id", sa.Integer(), nullable=True),
        sa.Column("ml_function_code", sa.String(length=100), nullable=True),
        sa.Column("decision", sa.String(length=50), nullable=False),
        sa.Column("criterion", sa.Text(), nullable=False),
        sa.Column("evidence_ref", sa.JSON(), nullable=True),
        sa.Column("argument_node_code", sa.String(length=50), nullable=False),
        sa.Column("regulator_agreed", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["gap_id"], ["normative_gaps.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("gap_justifications", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_gap_justifications_project_id"), ["project_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_gap_justifications_gap_id"), ["gap_id"], unique=False
        )

    op.create_table(
        "safety_case_documents",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("responsible_role", sa.String(length=255), nullable=False),
        sa.Column("source_stage", sa.String(length=50), nullable=False),
        sa.Column("version", sa.String(length=50), nullable=False),
        sa.Column("doc_date", sa.Date(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("safety_case_documents", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_safety_case_documents_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "nesting_checks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("element_type", sa.String(length=20), nullable=False),
        sa.Column("element_code", sa.String(length=100), nullable=False),
        sa.Column("key_attributes", sa.JSON(), nullable=False),
        sa.Column("approved_parameters", sa.JSON(), nullable=False),
        sa.Column("nested", sa.Boolean(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("repeated_stages", sa.JSON(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("nesting_checks", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_nesting_checks_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "supervision_actions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("action", sa.String(length=255), nullable=False),
        sa.Column("roles", sa.JSON(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("supervision_actions", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_supervision_actions_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "stat_control_periods",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("specification_version", sa.String(length=20), nullable=False),
        sa.Column("period_label", sa.String(length=100), nullable=False),
        sa.Column("lambda0", sa.Float(), nullable=False),
        sa.Column("t_period", sa.Float(), nullable=False),
        sa.Column("x_actual", sa.Float(), nullable=False),
        sa.Column("expected", sa.Float(), nullable=False),
        sa.Column("ucl", sa.Float(), nullable=False),
        sa.Column("cusum_c", sa.Float(), nullable=False),
        sa.Column("k_value", sa.Float(), nullable=False),
        sa.Column("h_value", sa.Float(), nullable=False),
        sa.Column("signal", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("stat_control_periods", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_stat_control_periods_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "change_records",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("initiator", sa.String(length=255), nullable=False),
        sa.Column("changed_elements", sa.Text(), nullable=False),
        sa.Column("impact_down", sa.Text(), nullable=False),
        sa.Column("impact_up", sa.Text(), nullable=False),
        sa.Column("change_class", sa.String(length=20), nullable=False),
        sa.Column("repeated_stages", sa.JSON(), nullable=False),
        sa.Column("repeated_scenarios", sa.JSON(), nullable=False),
        sa.Column("version", sa.String(length=50), nullable=False),
        sa.Column("regulator_decision", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("change_records", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_change_records_project_id"), ["project_id"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("change_records", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_change_records_project_id"))
    op.drop_table("change_records")

    with op.batch_alter_table("stat_control_periods", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_stat_control_periods_project_id"))
    op.drop_table("stat_control_periods")

    with op.batch_alter_table("supervision_actions", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_supervision_actions_project_id"))
    op.drop_table("supervision_actions")

    with op.batch_alter_table("nesting_checks", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_nesting_checks_project_id"))
    op.drop_table("nesting_checks")

    with op.batch_alter_table("safety_case_documents", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_safety_case_documents_project_id"))
    op.drop_table("safety_case_documents")

    with op.batch_alter_table("gap_justifications", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_gap_justifications_gap_id"))
        batch_op.drop_index(batch_op.f("ix_gap_justifications_project_id"))
    op.drop_table("gap_justifications")

    with op.batch_alter_table("evidence_items", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_evidence_items_project_id"))
    op.drop_table("evidence_items")

    with op.batch_alter_table("argument_nodes", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_argument_nodes_project_id"))
    op.drop_table("argument_nodes")
