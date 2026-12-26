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


class DegradationEvent(Base):
    __tablename__ = "degradation_events"
    __table_args__ = (
        UniqueConstraint("project_id", "code", name="uq_degradation_event_code"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    group: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    failed_elements: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    detection_method: Mapped[str] = mapped_column(Text, default="", nullable=False)
    affected_functions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    phase_codes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    consequence_cascade: Mapped[str] = mapped_column(Text, default="", nullable=False)
    severity_s: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    occurrence_o: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    detection_d: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    rpn: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    priority: Mapped[str] = mapped_column(String(20), default="low", nullable=False)
    nud_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    nud_agent: Mapped[str | None] = mapped_column(String(100), nullable=True)
    reaction: Mapped[str | None] = mapped_column(String(30), nullable=True)
    event_class: Mapped[str | None] = mapped_column(String(20), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class DegradedCharacteristic(Base):
    __tablename__ = "degraded_characteristics"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    state_code: Mapped[str] = mapped_column(String(50), nullable=False)
    event_codes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    function_code: Mapped[str] = mapped_column(String(50), nullable=False)
    remaining_path_set: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    range_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    accuracy_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    delay_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    single_sensor_factor: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    double_failure_prob: Mapped[float | None] = mapped_column(Float, nullable=True)
    double_failure_common_cause: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )
    is_significant: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    lambda_i: Mapped[float | None] = mapped_column(Float, nullable=True)
    lambda_j: Mapped[float | None] = mapped_column(Float, nullable=True)
    t_operation: Mapped[float | None] = mapped_column(Float, nullable=True)
    p_star: Mapped[float | None] = mapped_column(Float, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class RodAssessment(Base):
    __tablename__ = "rod_assessments"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    state_code: Mapped[str] = mapped_column(String(50), nullable=False)
    event_codes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    function_code: Mapped[str] = mapped_column(String(50), nullable=False)
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    recalculated_threshold: Mapped[float | None] = mapped_column(Float, nullable=True)
    rule_expression: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    mode: Mapped[str] = mapped_column(String(20), default="КУ", nullable=False)
    ooa_in_rod: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    boundary_class: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    strategy: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    rod_empty: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    monotonicity_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    composition_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    reaction: Mapped[str] = mapped_column(String(30), default="continue_rod", nullable=False)
    required_fallback: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    functioning_functions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    requirement_ref: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class RecoveryCondition(Base):
    __tablename__ = "recovery_conditions"
    __table_args__ = (
        UniqueConstraint("project_id", "event_code", name="uq_recovery_condition_event"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    event_code: Mapped[str] = mapped_column(String(50), nullable=False)
    return_condition_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    t_rec_sec: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    hysteresis: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    confirmation_who: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class Detector(Base):
    __tablename__ = "detectors"
    __table_args__ = (UniqueConstraint("project_id", "code", name="uq_detector_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    quantity: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    source1_sigma: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    source2_sigma: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    alpha: Mapped[float] = mapped_column(Float, default=0.001, nullable=False)
    n_consecutive: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    tick_sec: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    drift_rate: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    threshold_value: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    detection_time_sec: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    drift_at_detection: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    width_margin: Mapped[float | None] = mapped_column(Float, nullable=True)
    mvr_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    delta_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    requirement_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class LimitedFunctionalityIndicator(Base):
    __tablename__ = "limited_functionality_indicators"
    __table_args__ = (
        UniqueConstraint("project_id", "transition", name="uq_limited_functionality_transition"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    transition: Mapped[str] = mapped_column(String(20), nullable=False)
    intensity_per_hour: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    source: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )
