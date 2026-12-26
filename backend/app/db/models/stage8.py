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
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, utcnow


class Specification(Base):
    __tablename__ = "specifications"
    __table_args__ = (
        UniqueConstraint("project_id", "version", name="uq_specification_version"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    version: Mapped[str] = mapped_column(String(20), nullable=False)
    ontology_version: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="draft", nullable=False)
    assignment_method: Mapped[str] = mapped_column(
        String(20), default="restrictive", nullable=False
    )
    change_kind: Mapped[str] = mapped_column(String(10), default="patch", nullable=False)
    change_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    content: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    approved_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    statements: Mapped[list["SpecStatement"]] = relationship(
        back_populates="specification",
        cascade="all, delete-orphan",
        order_by="SpecStatement.position, SpecStatement.id",
    )
    reports: Mapped[list["AutoCheckReport"]] = relationship(
        back_populates="specification",
        cascade="all, delete-orphan",
        order_by="AutoCheckReport.id",
    )


class SpecStatement(Base):
    __tablename__ = "spec_statements"
    __table_args__ = (
        UniqueConstraint("specification_id", "code", name="uq_spec_statement_code"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    specification_id: Mapped[int] = mapped_column(
        ForeignKey("specifications.id", ondelete="CASCADE"), index=True, nullable=False
    )
    pair_id: Mapped[int | None] = mapped_column(
        ForeignKey("boundary_pairs.id", ondelete="SET NULL"), nullable=True
    )
    function_code: Mapped[str] = mapped_column(String(50), nullable=False)
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    mode: Mapped[str | None] = mapped_column(String(10), nullable=True)
    expression: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    boundary_class: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    strategy: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    control_method: Mapped[str] = mapped_column(Text, default="", nullable=False)
    source_ref: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    justification: Mapped[str] = mapped_column(Text, default="", nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    specification: Mapped[Specification] = relationship(back_populates="statements")


class AutoCheckReport(Base):
    __tablename__ = "auto_check_reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    specification_id: Mapped[int] = mapped_column(
        ForeignKey("specifications.id", ondelete="CASCADE"), index=True, nullable=False
    )
    run_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    results: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    summary: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    specification: Mapped[Specification] = relationship(back_populates="reports")


class MonitorConfig(Base):
    __tablename__ = "monitor_configs"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    specification_id: Mapped[int] = mapped_column(
        ForeignKey("specifications.id", ondelete="CASCADE"), index=True, nullable=False
    )
    statement_id: Mapped[int | None] = mapped_column(
        ForeignKey("spec_statements.id", ondelete="SET NULL"), nullable=True
    )
    parameter_code: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    source: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    error_value: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    frequency_hz: Mapped[float | None] = mapped_column(Float, nullable=True)
    fuzzy_support_low: Mapped[float | None] = mapped_column(Float, nullable=True)
    fuzzy_support_high: Mapped[float | None] = mapped_column(Float, nullable=True)
    fuzzy_core_low: Mapped[float | None] = mapped_column(Float, nullable=True)
    fuzzy_core_high: Mapped[float | None] = mapped_column(Float, nullable=True)
    lambda_out: Mapped[float | None] = mapped_column(Float, nullable=True)
    lambda_in: Mapped[float | None] = mapped_column(Float, nullable=True)
    forecast_horizon_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    reaction: Mapped[str] = mapped_column(Text, default="", nullable=False)
    request_rule: Mapped[str] = mapped_column(Text, default="", nullable=False)
    tick_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class RecordedDataSpec(Base):
    __tablename__ = "recorded_data_specs"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    specification_id: Mapped[int] = mapped_column(
        ForeignKey("specifications.id", ondelete="CASCADE"), index=True, nullable=False
    )
    group: Mapped[str] = mapped_column(String(20), nullable=False)
    composition: Mapped[str] = mapped_column(Text, default="", nullable=False)
    frequency: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    spec_version: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    monitor_version: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    purpose: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    retention: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class GeneratedView(Base):
    __tablename__ = "generated_views"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    specification_id: Mapped[int] = mapped_column(
        ForeignKey("specifications.id", ondelete="CASCADE"), index=True, nullable=False
    )
    view_type: Mapped[str] = mapped_column(String(30), nullable=False)
    side: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    template: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    template_version: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    spec_version: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    generated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    content_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)


class MetricRecord(Base):
    __tablename__ = "metric_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    specification_id: Mapped[int] = mapped_column(
        ForeignKey("specifications.id", ondelete="CASCADE"), index=True, nullable=False
    )
    condition_key: Mapped[str] = mapped_column(String(100), nullable=False)
    navigation_share: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    oa_length_pct: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    oa_time_pct: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    n_ho: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_continuous_oa_sec: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    p_x: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    expected_metric: Mapped[float | None] = mapped_column(Float, nullable=True)
    exposure: Mapped[float | None] = mapped_column(Float, nullable=True)
    avg_mu: Mapped[float | None] = mapped_column(Float, nullable=True)
    targets: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    goals_met: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    computed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class MeasureEffect(Base):
    __tablename__ = "measure_effects"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    condition_key: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    delta_rho: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    t_year_hours: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    c_hour: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    k_costs: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    eta: Mapped[float | None] = mapped_column(Float, nullable=True)
    goal_met: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    determining_criterion: Mapped[str | None] = mapped_column(String(100), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )
