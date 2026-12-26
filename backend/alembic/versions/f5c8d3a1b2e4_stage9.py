"""stage9 verification and validation

Revision ID: f5c8d3a1b2e4
Revises: e4b7c2a9d1f3
Create Date: 2026-12-24 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f5c8d3a1b2e4"
down_revision: str | None = "e4b7c2a9d1f3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "scenario_families",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=20), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("base_situation", sa.Text(), nullable=False),
        sa.Column("competence", sa.Text(), nullable=False),
        sa.Column("modifiers", sa.JSON(), nullable=False),
        sa.Column("mode", sa.String(length=10), nullable=False),
        sa.Column("phase_code", sa.String(length=50), nullable=False),
        sa.Column("system_state", sa.String(length=100), nullable=False),
        sa.Column("scenario_count", sa.Integer(), nullable=False),
        sa.Column("cell_status", sa.JSON(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("scenario_families", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_scenario_families_project_id"), ["project_id"], unique=False)

    op.create_table(
        "boundary_check_points",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("family_id", sa.Integer(), nullable=True),
        sa.Column("boundary_ref", sa.String(length=255), nullable=False),
        sa.Column("boundary_class", sa.String(length=50), nullable=False),
        sa.Column("theta", sa.Float(), nullable=False),
        sa.Column("beta", sa.Float(), nullable=False),
        sa.Column("sigma", sa.Float(), nullable=False),
        sa.Column("group", sa.String(length=20), nullable=False),
        sa.Column("attribute_value", sa.Float(), nullable=False),
        sa.Column("expected_reaction", sa.Text(), nullable=False),
        sa.Column("dynamic_rate", sa.Float(), nullable=True),
        sa.Column("runs", sa.Integer(), nullable=False),
        sa.Column("result", sa.String(length=20), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["family_id"], ["scenario_families.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("boundary_check_points", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_boundary_check_points_project_id"), ["project_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_boundary_check_points_family_id"), ["family_id"], unique=False)

    op.create_table(
        "test_plan_items",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("family_or_point", sa.String(length=255), nullable=False),
        sa.Column("level", sa.String(length=30), nullable=False),
        sa.Column("test_environment", sa.Text(), nullable=False),
        sa.Column("models_calibration", sa.Text(), nullable=False),
        sa.Column("tests_count", sa.Integer(), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("responsible", sa.String(length=255), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("test_plan_items", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_test_plan_items_project_id"), ["project_id"], unique=False)

    op.create_table(
        "test_protocols",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("scenario", sa.String(length=255), nullable=False),
        sa.Column("level", sa.String(length=30), nullable=False),
        sa.Column("zone", sa.String(length=20), nullable=False),
        sa.Column("success_criterion", sa.Text(), nullable=False),
        sa.Column("result", sa.String(length=20), nullable=False),
        sa.Column("failure_factor", sa.Text(), nullable=False),
        sa.Column("quality_metrics", sa.JSON(), nullable=False),
        sa.Column("system_version", sa.String(length=50), nullable=False),
        sa.Column("spec_version", sa.String(length=50), nullable=False),
        sa.Column("statement_code", sa.String(length=50), nullable=True),
        sa.Column("boundary_ref", sa.String(length=255), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("test_protocols", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_test_protocols_project_id"), ["project_id"], unique=False)

    op.create_table(
        "change_log_entries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("iteration", sa.Integer(), nullable=False),
        sa.Column("cause", sa.String(length=30), nullable=False),
        sa.Column("change_description", sa.Text(), nullable=False),
        sa.Column("scenarios", sa.JSON(), nullable=False),
        sa.Column("return_stage", sa.String(length=20), nullable=False),
        sa.Column("new_version", sa.String(length=50), nullable=False),
        sa.Column("entry_date", sa.Date(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("change_log_entries", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_change_log_entries_project_id"), ["project_id"], unique=False)

    op.create_table(
        "operational_data_checks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("condition_cell", sa.String(length=255), nullable=False),
        sa.Column("wc", sa.Float(), nullable=False),
        sa.Column("nc", sa.Integer(), nullable=False),
        sa.Column("trips_in_data", sa.Integer(), nullable=False),
        sa.Column("nc_ge_nmin", sa.Boolean(), nullable=False),
        sa.Column("required_tests", sa.Integer(), nullable=False),
        sa.Column("targeted_plan", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("operational_data_checks", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_operational_data_checks_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "coverage_assessments",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("specification_version", sa.String(length=20), nullable=False),
        sa.Column("cov2", sa.Float(), nullable=False),
        sa.Column("covw", sa.Float(), nullable=False),
        sa.Column("cov_target", sa.Float(), nullable=False),
        sa.Column("n_required", sa.Integer(), nullable=False),
        sa.Column("cl", sa.Float(), nullable=False),
        sa.Column("p_fail", sa.Float(), nullable=False),
        sa.Column("mtbf_required_hours", sa.Float(), nullable=True),
        sa.Column("observations_total", sa.Integer(), nullable=False),
        sa.Column("delta_k", sa.Integer(), nullable=False),
        sa.Column("f1", sa.Integer(), nullable=False),
        sa.Column("p_unseen", sa.Float(), nullable=False),
        sa.Column("p_unseen_max", sa.Float(), nullable=False),
        sa.Column("converged", sa.Boolean(), nullable=False),
        sa.Column("computed_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("coverage_assessments", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_coverage_assessments_project_id"), ["project_id"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("coverage_assessments", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_coverage_assessments_project_id"))
    op.drop_table("coverage_assessments")

    with op.batch_alter_table("operational_data_checks", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_operational_data_checks_project_id"))
    op.drop_table("operational_data_checks")

    with op.batch_alter_table("change_log_entries", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_change_log_entries_project_id"))
    op.drop_table("change_log_entries")

    with op.batch_alter_table("test_protocols", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_test_protocols_project_id"))
    op.drop_table("test_protocols")

    with op.batch_alter_table("test_plan_items", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_test_plan_items_project_id"))
    op.drop_table("test_plan_items")

    with op.batch_alter_table("boundary_check_points", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_boundary_check_points_family_id"))
        batch_op.drop_index(batch_op.f("ix_boundary_check_points_project_id"))
    op.drop_table("boundary_check_points")

    with op.batch_alter_table("scenario_families", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_scenario_families_project_id"))
    op.drop_table("scenario_families")
