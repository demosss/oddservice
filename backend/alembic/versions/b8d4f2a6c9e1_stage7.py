"""stage7 pue composition and mode automaton

Revision ID: b8d4f2a6c9e1
Revises: a7c3e9f1b2d4
Create Date: 2026-12-23 01:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b8d4f2a6c9e1"
down_revision: str | None = "a7c3e9f1b2d4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "pue_cells",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("phase_code", sa.String(length=50), nullable=False),
        sa.Column("situation_text", sa.String(length=255), nullable=False),
        sa.Column("function_code", sa.String(length=50), nullable=False),
        sa.Column("agent", sa.String(length=20), nullable=False),
        sa.Column("mode_area", sa.String(length=20), nullable=False),
        sa.Column("system_mode", sa.String(length=20), nullable=False),
        sa.Column("ksr_system_sec", sa.Float(), nullable=True),
        sa.Column("y1_ok", sa.Boolean(), nullable=False),
        sa.Column("y2_ok", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("pue_cells", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_pue_cells_project_id"), ["project_id"], unique=False)

    op.create_table(
        "tmr_measurements",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("factors", sa.JSON(), nullable=False),
        sa.Column("trials", sa.Integer(), nullable=False),
        sa.Column("median_sec", sa.Float(), nullable=True),
        sa.Column("empirical_quantile_sec", sa.Float(), nullable=True),
        sa.Column("model_mvr_sec", sa.Float(), nullable=True),
        sa.Column("model_mvr_raw_sec", sa.Float(), nullable=True),
        sa.Column("ln_mvr", sa.Float(), nullable=True),
        sa.Column("z_q", sa.Float(), nullable=True),
        sa.Column("x_type", sa.Integer(), nullable=False),
        sa.Column("x_load", sa.Integer(), nullable=False),
        sa.Column("accepted_mvr_sec", sa.Float(), nullable=True),
        sa.Column("delta_sec", sa.Float(), nullable=True),
        sa.Column("preliminary_mvr_sec", sa.Float(), nullable=True),
        sa.Column("q", sa.Float(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("tmr_measurements", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_tmr_measurements_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "fallback_states",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("level", sa.String(length=20), nullable=False),
        sa.Column("phase_codes", sa.JSON(), nullable=False),
        sa.Column("required_functions", sa.JSON(), nullable=False),
        sa.Column("time_to_reach_sec", sa.Float(), nullable=True),
        sa.Column("hold_time_sec", sa.Float(), nullable=True),
        sa.Column("next_on_expiry", sa.String(length=255), nullable=False),
        sa.Column("independent_functions_ok", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "code", name="uq_fallback_state_code"),
    )
    with op.batch_alter_table("fallback_states", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_fallback_states_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "automaton_transitions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("from_state", sa.String(length=20), nullable=False),
        sa.Column("to_state", sa.String(length=20), nullable=False),
        sa.Column("condition_text", sa.Text(), nullable=False),
        sa.Column("condition_expr", sa.JSON(), nullable=True),
        sa.Column("timer_name", sa.String(length=50), nullable=False),
        sa.Column("min_time_sec", sa.Float(), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("human_confirmation", sa.Boolean(), nullable=False),
        sa.Column("automaton_scope", sa.String(length=100), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "project_id", "number", name="uq_automaton_transition_number"
        ),
    )
    with op.batch_alter_table("automaton_transitions", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_automaton_transitions_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "request_points",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("boundary_or_state", sa.String(length=255), nullable=False),
        sa.Column("pair_id", sa.Integer(), nullable=True),
        sa.Column("v", sa.Float(), nullable=False),
        sa.Column("d_rs", sa.Float(), nullable=False),
        sa.Column("t_per", sa.Float(), nullable=False),
        sa.Column("d_req", sa.Float(), nullable=True),
        sa.Column("ksr_sec", sa.Float(), nullable=True),
        sa.Column("mvr_plus_delta_sec", sa.Float(), nullable=True),
        sa.Column("satisfied", sa.Boolean(), nullable=True),
        sa.Column("measure", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["pair_id"], ["boundary_pairs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("request_points", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_request_points_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "formal_check_reports",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("automaton", sa.String(length=100), nullable=False),
        sa.Column("property_code", sa.String(length=50), nullable=False),
        sa.Column("property_text", sa.Text(), nullable=False),
        sa.Column("result", sa.Boolean(), nullable=False),
        sa.Column("counterexample", sa.Text(), nullable=False),
        sa.Column("fix", sa.Text(), nullable=False),
        sa.Column("rechecked", sa.Boolean(), nullable=False),
        sa.Column("checked_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("formal_check_reports", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_formal_check_reports_project_id"), ["project_id"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("formal_check_reports", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_formal_check_reports_project_id"))
    op.drop_table("formal_check_reports")
    with op.batch_alter_table("request_points", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_request_points_project_id"))
    op.drop_table("request_points")
    with op.batch_alter_table("automaton_transitions", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_automaton_transitions_project_id"))
    op.drop_table("automaton_transitions")
    with op.batch_alter_table("fallback_states", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_fallback_states_project_id"))
    op.drop_table("fallback_states")
    with op.batch_alter_table("tmr_measurements", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_tmr_measurements_project_id"))
    op.drop_table("tmr_measurements")
    with op.batch_alter_table("pue_cells", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_pue_cells_project_id"))
    op.drop_table("pue_cells")
