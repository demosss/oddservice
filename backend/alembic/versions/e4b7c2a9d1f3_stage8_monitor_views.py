"""stage8 monitor views

Revision ID: e4b7c2a9d1f3
Revises: d6f2a8b4c1e7
Create Date: 2026-12-24 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e4b7c2a9d1f3"
down_revision: str | None = "d6f2a8b4c1e7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "monitor_configs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("specification_id", sa.Integer(), nullable=False),
        sa.Column("statement_id", sa.Integer(), nullable=True),
        sa.Column("parameter_code", sa.String(length=100), nullable=False),
        sa.Column("source", sa.String(length=255), nullable=False),
        sa.Column("error_value", sa.Float(), nullable=False),
        sa.Column("frequency_hz", sa.Float(), nullable=True),
        sa.Column("fuzzy_support_low", sa.Float(), nullable=True),
        sa.Column("fuzzy_support_high", sa.Float(), nullable=True),
        sa.Column("fuzzy_core_low", sa.Float(), nullable=True),
        sa.Column("fuzzy_core_high", sa.Float(), nullable=True),
        sa.Column("lambda_out", sa.Float(), nullable=True),
        sa.Column("lambda_in", sa.Float(), nullable=True),
        sa.Column("forecast_horizon_sec", sa.Float(), nullable=True),
        sa.Column("reaction", sa.Text(), nullable=False),
        sa.Column("request_rule", sa.Text(), nullable=False),
        sa.Column("tick_sec", sa.Float(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["specification_id"], ["specifications.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["statement_id"], ["spec_statements.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("monitor_configs", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_monitor_configs_project_id"), ["project_id"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_monitor_configs_specification_id"), ["specification_id"], unique=False
        )

    op.create_table(
        "recorded_data_specs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("specification_id", sa.Integer(), nullable=False),
        sa.Column("group", sa.String(length=20), nullable=False),
        sa.Column("composition", sa.Text(), nullable=False),
        sa.Column("frequency", sa.String(length=100), nullable=False),
        sa.Column("spec_version", sa.String(length=20), nullable=False),
        sa.Column("monitor_version", sa.String(length=20), nullable=False),
        sa.Column("purpose", sa.String(length=100), nullable=False),
        sa.Column("retention", sa.String(length=100), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["specification_id"], ["specifications.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("recorded_data_specs", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_recorded_data_specs_project_id"), ["project_id"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_recorded_data_specs_specification_id"), ["specification_id"], unique=False
        )

    op.create_table(
        "generated_views",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("specification_id", sa.Integer(), nullable=False),
        sa.Column("view_type", sa.String(length=30), nullable=False),
        sa.Column("side", sa.String(length=50), nullable=False),
        sa.Column("template", sa.String(length=255), nullable=False),
        sa.Column("template_version", sa.String(length=20), nullable=False),
        sa.Column("spec_version", sa.String(length=20), nullable=False),
        sa.Column("generated_at", sa.DateTime(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("content_md", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["specification_id"], ["specifications.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("generated_views", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_generated_views_project_id"), ["project_id"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_generated_views_specification_id"), ["specification_id"], unique=False
        )

    op.create_table(
        "metric_records",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("specification_id", sa.Integer(), nullable=False),
        sa.Column("condition_key", sa.String(length=100), nullable=False),
        sa.Column("navigation_share", sa.Float(), nullable=False),
        sa.Column("oa_length_pct", sa.Float(), nullable=False),
        sa.Column("oa_time_pct", sa.Float(), nullable=False),
        sa.Column("n_ho", sa.Integer(), nullable=False),
        sa.Column("max_continuous_oa_sec", sa.Float(), nullable=False),
        sa.Column("p_x", sa.Float(), nullable=False),
        sa.Column("expected_metric", sa.Float(), nullable=True),
        sa.Column("exposure", sa.Float(), nullable=True),
        sa.Column("avg_mu", sa.Float(), nullable=True),
        sa.Column("targets", sa.JSON(), nullable=False),
        sa.Column("goals_met", sa.Boolean(), nullable=False),
        sa.Column("computed_at", sa.DateTime(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["specification_id"], ["specifications.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("metric_records", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_metric_records_project_id"), ["project_id"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_metric_records_specification_id"), ["specification_id"], unique=False
        )

    op.create_table(
        "measure_effects",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("condition_key", sa.String(length=100), nullable=False),
        sa.Column("delta_rho", sa.Float(), nullable=False),
        sa.Column("t_year_hours", sa.Float(), nullable=False),
        sa.Column("c_hour", sa.Float(), nullable=False),
        sa.Column("k_costs", sa.Float(), nullable=False),
        sa.Column("eta", sa.Float(), nullable=True),
        sa.Column("goal_met", sa.Boolean(), nullable=False),
        sa.Column("determining_criterion", sa.String(length=100), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("measure_effects", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_measure_effects_project_id"), ["project_id"], unique=False)

    with op.batch_alter_table("stage_expert_reviews", schema=None) as batch_op:
        batch_op.add_column(sa.Column("context", sa.String(length=255), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("stage_expert_reviews", schema=None) as batch_op:
        batch_op.drop_column("context")

    with op.batch_alter_table("measure_effects", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_measure_effects_project_id"))
    op.drop_table("measure_effects")

    with op.batch_alter_table("metric_records", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_metric_records_specification_id"))
        batch_op.drop_index(batch_op.f("ix_metric_records_project_id"))
    op.drop_table("metric_records")

    with op.batch_alter_table("generated_views", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_generated_views_specification_id"))
        batch_op.drop_index(batch_op.f("ix_generated_views_project_id"))
    op.drop_table("generated_views")

    with op.batch_alter_table("recorded_data_specs", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_recorded_data_specs_specification_id"))
        batch_op.drop_index(batch_op.f("ix_recorded_data_specs_project_id"))
    op.drop_table("recorded_data_specs")

    with op.batch_alter_table("monitor_configs", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_monitor_configs_specification_id"))
        batch_op.drop_index(batch_op.f("ix_monitor_configs_project_id"))
    op.drop_table("monitor_configs")
