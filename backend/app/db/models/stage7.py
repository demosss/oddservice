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


class PueCell(Base):
    __tablename__ = "pue_cells"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    situation_text: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    function_code: Mapped[str] = mapped_column(String(50), nullable=False)
    agent: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    mode_area: Mapped[str] = mapped_column(String(20), default="ooa", nullable=False)
    system_mode: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    ksr_system_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    y1_ok: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    y2_ok: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class TmrMeasurement(Base):
    __tablename__ = "tmr_measurements"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    factors: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    trials: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    median_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    empirical_quantile_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    model_mvr_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    model_mvr_raw_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    ln_mvr: Mapped[float | None] = mapped_column(Float, nullable=True)
    z_q: Mapped[float | None] = mapped_column(Float, nullable=True)
    x_type: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    x_load: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    accepted_mvr_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    delta_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    preliminary_mvr_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    q: Mapped[float] = mapped_column(Float, default=0.95, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class FallbackState(Base):
    __tablename__ = "fallback_states"
    __table_args__ = (
        UniqueConstraint("project_id", "code", name="uq_fallback_state_code"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    level: Mapped[str] = mapped_column(String(20), default="mrc", nullable=False)
    phase_codes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    required_functions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    time_to_reach_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    hold_time_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    next_on_expiry: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    independent_functions_ok: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False
    )
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class AutomatonTransition(Base):
    __tablename__ = "automaton_transitions"
    __table_args__ = (
        UniqueConstraint("project_id", "number", name="uq_automaton_transition_number"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    from_state: Mapped[str] = mapped_column(String(20), nullable=False)
    to_state: Mapped[str] = mapped_column(String(20), nullable=False)
    condition_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    condition_expr: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    timer_name: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    min_time_sec: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    action: Mapped[str] = mapped_column(Text, default="", nullable=False)
    human_confirmation: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    automaton_scope: Mapped[str] = mapped_column(String(100), default="ТС", nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class RequestPoint(Base):
    __tablename__ = "request_points"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    boundary_or_state: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    pair_id: Mapped[int | None] = mapped_column(
        ForeignKey("boundary_pairs.id", ondelete="SET NULL"), nullable=True
    )
    v: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    d_rs: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    t_per: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    d_req: Mapped[float | None] = mapped_column(Float, nullable=True)
    ksr_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    mvr_plus_delta_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    satisfied: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    measure: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class FormalCheckReport(Base):
    __tablename__ = "formal_check_reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    automaton: Mapped[str] = mapped_column(String(100), default="ТС", nullable=False)
    property_code: Mapped[str] = mapped_column(String(50), nullable=False)
    property_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    result: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    counterexample: Mapped[str] = mapped_column(Text, default="", nullable=False)
    fix: Mapped[str] = mapped_column(Text, default="", nullable=False)
    rechecked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    checked_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class OddMapCell(Base):
    __tablename__ = "odd_map_cells"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "condition_key", "start_pos", "end_pos", name="uq_odd_map_cell_range"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    condition_key: Mapped[str] = mapped_column(String(100), nullable=False)
    start_pos: Mapped[float] = mapped_column(Float, nullable=False)
    end_pos: Mapped[float] = mapped_column(Float, nullable=False)
    phase_code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    section_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    node_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    mode: Mapped[str] = mapped_column(String(10), default="", nullable=False)
    v_lim: Mapped[float | None] = mapped_column(Float, nullable=True)
    request_point: Mapped[float | None] = mapped_column(Float, nullable=True)
    length: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    time_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class OaShareResult(Base):
    __tablename__ = "oa_share_results"
    __table_args__ = (
        UniqueConstraint("project_id", "condition_key", name="uq_oa_share_condition"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    condition_key: Mapped[str] = mapped_column(String(100), nullable=False)
    rho_time: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    rho_length: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    target_rho: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    n_ho: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    n_transitions: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    meets_target: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class ExpansionMeasure(Base):
    __tablename__ = "expansion_measures"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    condition_key: Mapped[str] = mapped_column(String(100), nullable=False)
    section_label: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    k_star: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    measure: Mapped[str] = mapped_column(Text, default="", nullable=False)
    expected_effect: Mapped[str] = mapped_column(Text, default="", nullable=False)
    addressee: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="proposed", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class Stage7Requirement(Base):
    __tablename__ = "stage7_requirements"
    __table_args__ = (
        UniqueConstraint("project_id", "number", name="uq_stage7_requirement_number"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    group: Mapped[str] = mapped_column(String(30), nullable=False)
    requirement: Mapped[str] = mapped_column(Text, default="", nullable=False)
    justification: Mapped[str] = mapped_column(Text, default="", nullable=False)
    comm_quality_level: Mapped[int | None] = mapped_column(Integer, nullable=True)
    allowed_phases: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    alternative: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )
