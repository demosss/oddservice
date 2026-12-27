from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, utcnow


class Function(Base):
    __tablename__ = "functions"
    __table_args__ = (UniqueConstraint("project_id", "code", name="uq_function_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    system_id: Mapped[int | None] = mapped_column(
        ForeignKey("system_elements.id", ondelete="SET NULL"), index=True, nullable=True
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    tasks: Mapped[str] = mapped_column(Text, default="", nullable=False)
    norm_requirement_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    is_critical: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    phase_codes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    implementation_stages: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    supervision: Mapped[str] = mapped_column(Text, default="", nullable=False)
    mode: Mapped[str] = mapped_column(String(20), default="ВЫКЛ", nullable=False)
    depends_on: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    typical_function: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class FunctionParameter(Base):
    __tablename__ = "function_parameters"
    __table_args__ = (
        UniqueConstraint("function_id", "parameter_code", name="uq_function_parameter"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    function_id: Mapped[int] = mapped_column(
        ForeignKey("functions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    parameter_code: Mapped[str] = mapped_column(String(100), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class FunctionParameterSignificance(Base):
    __tablename__ = "function_parameter_significance"
    __table_args__ = (
        UniqueConstraint(
            "function_id", "parameter_code", name="uq_function_parameter_significance"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    function_id: Mapped[int] = mapped_column(
        ForeignKey("functions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    parameter_code: Mapped[str] = mapped_column(String(100), nullable=False)
    mean_score: Mapped[float] = mapped_column(Float, nullable=False)
    is_significant: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    expert_round_id: Mapped[int | None] = mapped_column(
        ForeignKey("expert_rounds.id", ondelete="SET NULL"), index=True, nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class SystemElement(Base):
    __tablename__ = "system_elements"
    __table_args__ = (UniqueConstraint("project_id", "code", name="uq_system_element_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("system_elements.id", ondelete="SET NULL"), index=True, nullable=True
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    kind: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    is_external: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    power_source: Mapped[str] = mapped_column(Text, default="", nullable=False)
    comm_channel: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class PathSet(Base):
    __tablename__ = "path_sets"
    __table_args__ = (
        UniqueConstraint(
            "project_id",
            "function_code",
            "agent",
            "set_number",
            name="uq_path_set_number",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    function_code: Mapped[str] = mapped_column(String(50), nullable=False)
    agent: Mapped[str] = mapped_column(String(10), nullable=False)
    set_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    elements: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    common_element: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    redundancy: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    stability_method: Mapped[str] = mapped_column(Text, default="", nullable=False)
    designer_requirement: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class FunctionalMappingCell(Base):
    __tablename__ = "functional_mapping_cells"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "function_code", "phase_code", name="uq_fo_cell_pair"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    function_code: Mapped[str] = mapped_column(String(50), nullable=False)
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    agent: Mapped[str] = mapped_column(String(10), default="A", nullable=False)
    mode: Mapped[str] = mapped_column(String(20), default="ВЫКЛ", nullable=False)
    backup_agent: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    max_norm_mode: Mapped[str | None] = mapped_column(String(20), nullable=True)
    violation_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    correction: Mapped[str] = mapped_column(Text, default="", nullable=False)
    lnrn: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    da: Mapped[str | None] = mapped_column(String(10), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    is_stale: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class WorkloadPhase(Base):
    __tablename__ = "workload_phases"
    __table_args__ = (
        UniqueConstraint("project_id", "phase_code", name="uq_workload_phase"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    t_hours: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    responsible_post: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    f6_mode: Mapped[str] = mapped_column(String(20), default="ВЫКЛ", nullable=False)
    omega: Mapped[float | None] = mapped_column(Float, nullable=True)
    tau_hours: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class ExternalSystem(Base):
    __tablename__ = "external_systems"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    functions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    phases: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    condition_expression: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    pathset_share: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    role: Mapped[str] = mapped_column(String(30), default="degradation_event", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class OperationModeRequirement(Base):
    __tablename__ = "operation_mode_requirements"
    __table_args__ = (
        UniqueConstraint("project_id", "phase_code", name="uq_operation_mode_phase"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    function_modes: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    lnrn: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    responsible_for_vehicle: Mapped[str] = mapped_column(Text, default="", nullable=False)
    onboard_requirements: Mapped[str] = mapped_column(Text, default="", nullable=False)
    external_requirements: Mapped[str] = mapped_column(Text, default="", nullable=False)
    compliance_norm: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class ControlLink(Base):
    __tablename__ = "control_links"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), default="control", nullable=False)
    from_agent: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    to_agent: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    content: Mapped[str] = mapped_column(Text, default="", nullable=False)
    channel: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    l95_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    bandwidth_mbps: Mapped[float | None] = mapped_column(Float, nullable=True)
    availability_eta: Mapped[float | None] = mapped_column(Float, nullable=True)


class ChannelAdmissibility(Base):
    __tablename__ = "channel_admissibility"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "phase_code", "channel", name="uq_channel_admissibility"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    channel: Mapped[str] = mapped_column(String(255), nullable=False)
    l95_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    bandwidth_mbps: Mapped[float | None] = mapped_column(Float, nullable=True)
    availability_eta: Mapped[float | None] = mapped_column(Float, nullable=True)
    nu_from_center_allowed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    ku_with_center_supervision_allowed: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )
    backup_channel: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
