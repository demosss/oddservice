"""stage6 degradation and failures

Revision ID: a7c3e9f1b2d4
Revises: 5f0a9c2d7b41
Create Date: 2026-12-22 23:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a7c3e9f1b2d4"
down_revision: str | None = "5f0a9c2d7b41"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "degradation_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("group", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("failed_elements", sa.JSON(), nullable=False),
        sa.Column("detection_method", sa.Text(), nullable=False),
        sa.Column("affected_functions", sa.JSON(), nullable=False),
        sa.Column("phase_codes", sa.JSON(), nullable=False),
        sa.Column("consequence_cascade", sa.Text(), nullable=False),
        sa.Column("severity_s", sa.Integer(), nullable=False),
        sa.Column("occurrence_o", sa.Integer(), nullable=False),
        sa.Column("detection_d", sa.Integer(), nullable=False),
        sa.Column("rpn", sa.Integer(), nullable=False),
        sa.Column("priority", sa.String(length=20), nullable=False),
        sa.Column("nud_type", sa.String(length=40), nullable=True),
        sa.Column("nud_agent", sa.String(length=100), nullable=True),
        sa.Column("reaction", sa.String(length=30), nullable=True),
        sa.Column("event_class", sa.String(length=20), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "code", name="uq_degradation_event_code"),
    )
    with op.batch_alter_table("degradation_events", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_degradation_events_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "degraded_characteristics",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("state_code", sa.String(length=50), nullable=False),
        sa.Column("event_codes", sa.JSON(), nullable=False),
        sa.Column("function_code", sa.String(length=50), nullable=False),
        sa.Column("remaining_path_set", sa.String(length=255), nullable=False),
        sa.Column("range_value", sa.Float(), nullable=True),
        sa.Column("accuracy_value", sa.Float(), nullable=True),
        sa.Column("delay_value", sa.Float(), nullable=True),
        sa.Column("single_sensor_factor", sa.Float(), nullable=False),
        sa.Column("double_failure_prob", sa.Float(), nullable=True),
        sa.Column("double_failure_common_cause", sa.Boolean(), nullable=False),
        sa.Column("is_significant", sa.Boolean(), nullable=False),
        sa.Column("lambda_i", sa.Float(), nullable=True),
        sa.Column("lambda_j", sa.Float(), nullable=True),
        sa.Column("t_operation", sa.Float(), nullable=True),
        sa.Column("p_star", sa.Float(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("degraded_characteristics", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_degraded_characteristics_project_id"),
            ["project_id"],
            unique=False,
        )

    op.create_table(
        "rod_assessments",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("state_code", sa.String(length=50), nullable=False),
        sa.Column("event_codes", sa.JSON(), nullable=False),
        sa.Column("function_code", sa.String(length=50), nullable=False),
        sa.Column("phase_code", sa.String(length=50), nullable=False),
        sa.Column("recalculated_threshold", sa.Float(), nullable=True),
        sa.Column("rule_expression", sa.JSON(), nullable=True),
        sa.Column("mode", sa.String(length=20), nullable=False),
        sa.Column("ooa_in_rod", sa.Boolean(), nullable=False),
        sa.Column("boundary_class", sa.String(length=20), nullable=False),
        sa.Column("strategy", sa.String(length=100), nullable=False),
        sa.Column("rod_empty", sa.Boolean(), nullable=False),
        sa.Column("monotonicity_ok", sa.Boolean(), nullable=True),
        sa.Column("composition_ok", sa.Boolean(), nullable=True),
        sa.Column("reaction", sa.String(length=30), nullable=False),
        sa.Column("required_fallback", sa.String(length=255), nullable=False),
        sa.Column("functioning_functions", sa.JSON(), nullable=False),
        sa.Column("requirement_ref", sa.String(length=255), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("rod_assessments", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_rod_assessments_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "recovery_conditions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("event_code", sa.String(length=50), nullable=False),
        sa.Column("return_condition_text", sa.Text(), nullable=False),
        sa.Column("t_rec_sec", sa.Float(), nullable=False),
        sa.Column("hysteresis", sa.Float(), nullable=False),
        sa.Column("confirmation_who", sa.String(length=255), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "event_code", name="uq_recovery_condition_event"),
    )
    with op.batch_alter_table("recovery_conditions", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_recovery_conditions_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "detectors",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("quantity", sa.String(length=255), nullable=False),
        sa.Column("source1_sigma", sa.Float(), nullable=False),
        sa.Column("source2_sigma", sa.Float(), nullable=False),
        sa.Column("alpha", sa.Float(), nullable=False),
        sa.Column("n_consecutive", sa.Integer(), nullable=False),
        sa.Column("tick_sec", sa.Float(), nullable=False),
        sa.Column("drift_rate", sa.Float(), nullable=False),
        sa.Column("threshold_value", sa.Float(), nullable=False),
        sa.Column("detection_time_sec", sa.Float(), nullable=False),
        sa.Column("drift_at_detection", sa.Float(), nullable=False),
        sa.Column("width_margin", sa.Float(), nullable=True),
        sa.Column("mvr_sec", sa.Float(), nullable=True),
        sa.Column("delta_sec", sa.Float(), nullable=True),
        sa.Column("requirement_text", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "code", name="uq_detector_code"),
    )
    with op.batch_alter_table("detectors", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_detectors_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "limited_functionality_indicators",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("transition", sa.String(length=20), nullable=False),
        sa.Column("intensity_per_hour", sa.Float(), nullable=False),
        sa.Column("source", sa.String(length=255), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "project_id", "transition", name="uq_limited_functionality_transition"
        ),
    )
    with op.batch_alter_table("limited_functionality_indicators", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_limited_functionality_indicators_project_id"),
            ["project_id"],
            unique=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("limited_functionality_indicators", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_limited_functionality_indicators_project_id"))
    op.drop_table("limited_functionality_indicators")
    with op.batch_alter_table("detectors", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_detectors_project_id"))
    op.drop_table("detectors")
    with op.batch_alter_table("recovery_conditions", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_recovery_conditions_project_id"))
    op.drop_table("recovery_conditions")
    with op.batch_alter_table("rod_assessments", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_rod_assessments_project_id"))
    op.drop_table("rod_assessments")
    with op.batch_alter_table("degraded_characteristics", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_degraded_characteristics_project_id"))
    op.drop_table("degraded_characteristics")
    with op.batch_alter_table("degradation_events", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_degradation_events_project_id"))
    op.drop_table("degradation_events")
