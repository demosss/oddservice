from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, utcnow


class TodDescription(Base):
    __tablename__ = "tod_descriptions"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    purpose: Mapped[str] = mapped_column(Text, default="", nullable=False)
    transportations: Mapped[str] = mapped_column(Text, default="", nullable=False)
    points: Mapped[str] = mapped_column(Text, default="", nullable=False)
    schedule: Mapped[str] = mapped_column(Text, default="", nullable=False)
    area: Mapped[str] = mapped_column(Text, default="", nullable=False)
    season_period: Mapped[str] = mapped_column(Text, default="", nullable=False)
    time_of_day: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    condition_ranges: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    tod_prime_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    concept_general: Mapped[str] = mapped_column(Text, default="", nullable=False)
    concept_customer: Mapped[str] = mapped_column(Text, default="", nullable=False)
    concept_agreed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class OperationStage(Base):
    __tablename__ = "operation_stages"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    stage_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    functions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class PhaseHierarchyNode(Base):
    __tablename__ = "phase_hierarchy"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    level: Mapped[str] = mapped_column(String(20), default="phase", nullable=False)
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("phase_hierarchy.id", ondelete="SET NULL"), index=True, nullable=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    interval_start: Mapped[float | None] = mapped_column(Float, nullable=True)
    interval_end: Mapped[float | None] = mapped_column(Float, nullable=True)
    interval_unit: Mapped[str | None] = mapped_column(String(20), nullable=True)
    tasks: Mapped[str] = mapped_column(Text, default="", nullable=False)
    phase_kind: Mapped[str] = mapped_column(String(20), default="regular", nullable=False)
    planning_level: Mapped[str] = mapped_column(String(20), default="operational", nullable=False)
    managed_constraints: Mapped[str] = mapped_column(Text, default="", nullable=False)
    unmanaged_constraints: Mapped[str] = mapped_column(Text, default="", nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class RouteProfileCell(Base):
    __tablename__ = "route_profile_cells"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    cell_number: Mapped[int] = mapped_column(Integer, nullable=False)
    start_pos: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    end_pos: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    factor: Mapped[str] = mapped_column(String(100), default="основной", nullable=False)
    attribute_code: Mapped[str] = mapped_column(String(100), nullable=False)
    reference_value: Mapped[object | None] = mapped_column(JSON, nullable=True)
    transfer_coefficient: Mapped[float | None] = mapped_column(Float, nullable=True)
    design_value: Mapped[object | None] = mapped_column(JSON, nullable=True)
    mandatory_point: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    source: Mapped[str] = mapped_column(Text, default="", nullable=False)
    source_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    interpolation: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class RouteSection(Base):
    __tablename__ = "route_sections"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    section_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    first_cell: Mapped[int] = mapped_column(Integer, nullable=False)
    last_cell: Mapped[int] = mapped_column(Integer, nullable=False)
    length: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    attributes: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    mandatory_boundary_points: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    design_factor: Mapped[str] = mapped_column(String(100), default="основной", nullable=False)
    homogeneous: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class RouteGraphNode(Base):
    __tablename__ = "route_graph_nodes"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), default="place", nullable=False)
    node_type: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    attributes: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    obstacle_basis: Mapped[str] = mapped_column(Text, default="", nullable=False)
    source: Mapped[str] = mapped_column(Text, default="", nullable=False)
    source_date: Mapped[date | None] = mapped_column(Date, nullable=True)


class RouteGraphEdge(Base):
    __tablename__ = "route_graph_edges"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    from_node_id: Mapped[int] = mapped_column(
        ForeignKey("route_graph_nodes.id", ondelete="CASCADE"), index=True, nullable=False
    )
    to_node_id: Mapped[int] = mapped_column(
        ForeignKey("route_graph_nodes.id", ondelete="CASCADE"), index=True, nullable=False
    )
    section_id: Mapped[int | None] = mapped_column(
        ForeignKey("route_sections.id", ondelete="SET NULL"), index=True, nullable=True
    )
    edge_type: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    attributes: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    design_factor: Mapped[str] = mapped_column(String(100), default="основной", nullable=False)
    length: Mapped[float | None] = mapped_column(Float, nullable=True)


class SectionGrouping(Base):
    __tablename__ = "section_groupings"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    k: Mapped[int] = mapped_column(Integer, nullable=False)
    labels: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    mean_silhouette: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    type_mixing: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    stability_interval: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    selected: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    details: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class TripPhase(Base):
    __tablename__ = "trip_phases"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    phase_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_new_attribute: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    tasks: Mapped[str] = mapped_column(Text, default="", nullable=False)
    allowed_section_types: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    allowed_node_types: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    parameter_ranges: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    modifiers: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    normative_conditions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    source_group: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class OperationExposure(Base):
    __tablename__ = "operation_exposures"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    phase_code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    path_share: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    time_share: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    condition_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    repeatability: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    exposure: Mapped[float | None] = mapped_column(Float, nullable=True)
    joint_series: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    source_period: Mapped[str] = mapped_column(Text, default="", nullable=False)
    uncertainty: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class StageExpertReview(Base):
    __tablename__ = "stage_expert_reviews"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    stage: Mapped[str] = mapped_column(String(10), default="3", nullable=False)
    expert: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    remark: Mapped[str] = mapped_column(Text, default="", nullable=False)
    remark_type: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    action: Mapped[str] = mapped_column(Text, default="", nullable=False)
    return_step: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    context: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="open", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
