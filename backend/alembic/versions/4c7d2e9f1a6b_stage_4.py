"""stage 4

Revision ID: 4c7d2e9f1a6b
Revises: 9b1e4f2a7c3d
Create Date: 2026-12-21 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "4c7d2e9f1a6b"
down_revision: str | None = "9b1e4f2a7c3d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "functions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("tasks", sa.Text(), nullable=False),
        sa.Column("norm_requirement_code", sa.String(length=100), nullable=True),
        sa.Column("is_critical", sa.Boolean(), nullable=False),
        sa.Column("phase_codes", sa.JSON(), nullable=False),
        sa.Column("implementation_stages", sa.JSON(), nullable=False),
        sa.Column("supervision", sa.Text(), nullable=False),
        sa.Column("mode", sa.String(length=20), nullable=False),
        sa.Column("depends_on", sa.JSON(), nullable=False),
        sa.Column("typical_function", sa.String(length=255), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "code", name="uq_function_code"),
    )
    with op.batch_alter_table("functions", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_functions_project_id"), ["project_id"], unique=False)

    op.create_table(
        "system_elements",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("kind", sa.String(length=100), nullable=False),
        sa.Column("is_external", sa.Boolean(), nullable=False),
        sa.Column("power_source", sa.Text(), nullable=False),
        sa.Column("comm_channel", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", "code", name="uq_system_element_code"),
    )
    with op.batch_alter_table("system_elements", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_system_elements_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "path_sets",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("function_code", sa.String(length=50), nullable=False),
        sa.Column("agent", sa.String(length=10), nullable=False),
        sa.Column("set_number", sa.Integer(), nullable=False),
        sa.Column("elements", sa.JSON(), nullable=False),
        sa.Column("common_element", sa.String(length=255), nullable=False),
        sa.Column("redundancy", sa.Integer(), nullable=False),
        sa.Column("stability_method", sa.Text(), nullable=False),
        sa.Column("designer_requirement", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "project_id",
            "function_code",
            "agent",
            "set_number",
            name="uq_path_set_number",
        ),
    )
    with op.batch_alter_table("path_sets", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_path_sets_project_id"), ["project_id"], unique=False)

    op.create_table(
        "control_links",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("from_agent", sa.String(length=100), nullable=False),
        sa.Column("to_agent", sa.String(length=100), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("channel", sa.String(length=255), nullable=False),
        sa.Column("l95_sec", sa.Float(), nullable=True),
        sa.Column("bandwidth_mbps", sa.Float(), nullable=True),
        sa.Column("availability_eta", sa.Float(), nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("control_links", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_control_links_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "channel_admissibility",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("phase_code", sa.String(length=50), nullable=False),
        sa.Column("channel", sa.String(length=255), nullable=False),
        sa.Column("l95_sec", sa.Float(), nullable=True),
        sa.Column("bandwidth_mbps", sa.Float(), nullable=True),
        sa.Column("availability_eta", sa.Float(), nullable=True),
        sa.Column("nu_from_center_allowed", sa.Boolean(), nullable=False),
        sa.Column("ku_with_center_supervision_allowed", sa.Boolean(), nullable=False),
        sa.Column("backup_channel", sa.String(length=255), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "project_id", "phase_code", "channel", name="uq_channel_admissibility"
        ),
    )
    with op.batch_alter_table("channel_admissibility", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_channel_admissibility_project_id"), ["project_id"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("channel_admissibility", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_channel_admissibility_project_id"))
    op.drop_table("channel_admissibility")
    with op.batch_alter_table("control_links", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_control_links_project_id"))
    op.drop_table("control_links")
    with op.batch_alter_table("path_sets", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_path_sets_project_id"))
    op.drop_table("path_sets")
    with op.batch_alter_table("system_elements", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_system_elements_project_id"))
    op.drop_table("system_elements")
    with op.batch_alter_table("functions", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_functions_project_id"))
    op.drop_table("functions")
