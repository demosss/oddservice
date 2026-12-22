"""stage 3

Revision ID: 9b1e4f2a7c3d
Revises: c3a1b2d4e5f6
Create Date: 2026-12-21 01:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "9b1e4f2a7c3d"
down_revision: str | None = "c3a1b2d4e5f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "tod_descriptions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("transportations", sa.Text(), nullable=False),
        sa.Column("points", sa.Text(), nullable=False),
        sa.Column("schedule", sa.Text(), nullable=False),
        sa.Column("area", sa.Text(), nullable=False),
        sa.Column("season_period", sa.Text(), nullable=False),
        sa.Column("time_of_day", sa.JSON(), nullable=False),
        sa.Column("condition_ranges", sa.JSON(), nullable=False),
        sa.Column("tod_prime_notes", sa.Text(), nullable=False),
        sa.Column("concept_general", sa.Text(), nullable=False),
        sa.Column("concept_customer", sa.Text(), nullable=False),
        sa.Column("concept_agreed", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("tod_descriptions", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_tod_descriptions_project_id"), ["project_id"], unique=True
        )

    op.create_table(
        "operation_stages",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("stage_order", sa.Integer(), nullable=False),
        sa.Column("functions", sa.JSON(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("operation_stages", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_operation_stages_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "phase_hierarchy",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("level", sa.String(length=20), nullable=False),
        sa.Column("parent_id", sa.Integer(), nullable=True),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("interval_start", sa.Float(), nullable=True),
        sa.Column("interval_end", sa.Float(), nullable=True),
        sa.Column("interval_unit", sa.String(length=20), nullable=True),
        sa.Column("tasks", sa.Text(), nullable=False),
        sa.Column("phase_kind", sa.String(length=20), nullable=False),
        sa.Column("planning_level", sa.String(length=20), nullable=False),
        sa.Column("managed_constraints", sa.Text(), nullable=False),
        sa.Column("unmanaged_constraints", sa.Text(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["parent_id"], ["phase_hierarchy.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("phase_hierarchy", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_phase_hierarchy_project_id"), ["project_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_phase_hierarchy_parent_id"), ["parent_id"], unique=False
        )

    op.create_table(
        "route_profile_cells",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("cell_number", sa.Integer(), nullable=False),
        sa.Column("start_pos", sa.Float(), nullable=False),
        sa.Column("end_pos", sa.Float(), nullable=False),
        sa.Column("factor", sa.String(length=100), nullable=False),
        sa.Column("attribute_code", sa.String(length=100), nullable=False),
        sa.Column("reference_value", sa.JSON(), nullable=True),
        sa.Column("transfer_coefficient", sa.Float(), nullable=True),
        sa.Column("design_value", sa.JSON(), nullable=True),
        sa.Column("mandatory_point", sa.Boolean(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("source_date", sa.Date(), nullable=True),
        sa.Column("interpolation", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("route_profile_cells", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_route_profile_cells_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "route_sections",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("section_order", sa.Integer(), nullable=False),
        sa.Column("first_cell", sa.Integer(), nullable=False),
        sa.Column("last_cell", sa.Integer(), nullable=False),
        sa.Column("length", sa.Float(), nullable=False),
        sa.Column("attributes", sa.JSON(), nullable=False),
        sa.Column("mandatory_boundary_points", sa.Boolean(), nullable=False),
        sa.Column("design_factor", sa.String(length=100), nullable=False),
        sa.Column("homogeneous", sa.Boolean(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("route_sections", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_route_sections_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "route_graph_nodes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("node_type", sa.String(length=255), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("attributes", sa.JSON(), nullable=False),
        sa.Column("obstacle_basis", sa.Text(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("source_date", sa.Date(), nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("route_graph_nodes", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_route_graph_nodes_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "route_graph_edges",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("from_node_id", sa.Integer(), nullable=False),
        sa.Column("to_node_id", sa.Integer(), nullable=False),
        sa.Column("section_id", sa.Integer(), nullable=True),
        sa.Column("edge_type", sa.String(length=255), nullable=False),
        sa.Column("attributes", sa.JSON(), nullable=False),
        sa.Column("design_factor", sa.String(length=100), nullable=False),
        sa.Column("length", sa.Float(), nullable=True),
        sa.ForeignKeyConstraint(
            ["from_node_id"], ["route_graph_nodes.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["section_id"], ["route_sections.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["to_node_id"], ["route_graph_nodes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("route_graph_edges", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_route_graph_edges_from_node_id"), ["from_node_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_route_graph_edges_project_id"), ["project_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_route_graph_edges_section_id"), ["section_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_route_graph_edges_to_node_id"), ["to_node_id"], unique=False
        )

    op.create_table(
        "section_groupings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("k", sa.Integer(), nullable=False),
        sa.Column("labels", sa.JSON(), nullable=False),
        sa.Column("mean_silhouette", sa.Float(), nullable=False),
        sa.Column("type_mixing", sa.Boolean(), nullable=False),
        sa.Column("stability_interval", sa.String(length=50), nullable=False),
        sa.Column("selected", sa.Boolean(), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("section_groupings", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_section_groupings_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "trip_phases",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("phase_order", sa.Integer(), nullable=False),
        sa.Column("is_new_attribute", sa.Boolean(), nullable=False),
        sa.Column("tasks", sa.Text(), nullable=False),
        sa.Column("allowed_section_types", sa.JSON(), nullable=False),
        sa.Column("allowed_node_types", sa.JSON(), nullable=False),
        sa.Column("parameter_ranges", sa.JSON(), nullable=False),
        sa.Column("modifiers", sa.JSON(), nullable=False),
        sa.Column("normative_conditions", sa.JSON(), nullable=False),
        sa.Column("source_group", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("trip_phases", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_trip_phases_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "operation_exposures",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("phase_code", sa.String(length=50), nullable=False),
        sa.Column("path_share", sa.Float(), nullable=False),
        sa.Column("time_share", sa.Float(), nullable=False),
        sa.Column("condition_text", sa.Text(), nullable=False),
        sa.Column("repeatability", sa.Float(), nullable=False),
        sa.Column("exposure", sa.Float(), nullable=True),
        sa.Column("joint_series", sa.Boolean(), nullable=False),
        sa.Column("source_period", sa.Text(), nullable=False),
        sa.Column("uncertainty", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("operation_exposures", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_operation_exposures_project_id"), ["project_id"], unique=False
        )

    op.create_table(
        "stage_expert_reviews",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("project_id", sa.Integer(), nullable=False),
        sa.Column("stage", sa.String(length=10), nullable=False),
        sa.Column("expert", sa.String(length=255), nullable=False),
        sa.Column("remark", sa.Text(), nullable=False),
        sa.Column("remark_type", sa.String(length=50), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("return_step", sa.String(length=50), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("closed_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("stage_expert_reviews", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_stage_expert_reviews_project_id"), ["project_id"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("stage_expert_reviews", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_stage_expert_reviews_project_id"))
    op.drop_table("stage_expert_reviews")

    with op.batch_alter_table("operation_exposures", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_operation_exposures_project_id"))
    op.drop_table("operation_exposures")

    with op.batch_alter_table("trip_phases", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_trip_phases_project_id"))
    op.drop_table("trip_phases")

    with op.batch_alter_table("section_groupings", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_section_groupings_project_id"))
    op.drop_table("section_groupings")

    with op.batch_alter_table("route_graph_edges", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_route_graph_edges_to_node_id"))
        batch_op.drop_index(batch_op.f("ix_route_graph_edges_section_id"))
        batch_op.drop_index(batch_op.f("ix_route_graph_edges_project_id"))
        batch_op.drop_index(batch_op.f("ix_route_graph_edges_from_node_id"))
    op.drop_table("route_graph_edges")

    with op.batch_alter_table("route_graph_nodes", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_route_graph_nodes_project_id"))
    op.drop_table("route_graph_nodes")

    with op.batch_alter_table("route_sections", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_route_sections_project_id"))
    op.drop_table("route_sections")

    with op.batch_alter_table("route_profile_cells", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_route_profile_cells_project_id"))
    op.drop_table("route_profile_cells")

    with op.batch_alter_table("phase_hierarchy", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_phase_hierarchy_parent_id"))
        batch_op.drop_index(batch_op.f("ix_phase_hierarchy_project_id"))
    op.drop_table("phase_hierarchy")

    with op.batch_alter_table("operation_stages", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_operation_stages_project_id"))
    op.drop_table("operation_stages")

    with op.batch_alter_table("tod_descriptions", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_tod_descriptions_project_id"))
    op.drop_table("tod_descriptions")
