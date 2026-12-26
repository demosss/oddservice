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


class ScenarioFamily(Base):
    __tablename__ = "scenario_families"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(20), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    base_situation: Mapped[str] = mapped_column(Text, default="", nullable=False)
    competence: Mapped[str] = mapped_column(Text, default="", nullable=False)
    modifiers: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    mode: Mapped[str] = mapped_column(String(10), default="", nullable=False)
    phase_code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    system_state: Mapped[str] = mapped_column(String(100), default="healthy", nullable=False)
    scenario_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cell_status: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class BoundaryCheckPoint(Base):
    __tablename__ = "boundary_check_points"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    family_id: Mapped[int | None] = mapped_column(
        ForeignKey("scenario_families.id", ondelete="SET NULL"), index=True, nullable=True
    )
    boundary_ref: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    boundary_class: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    theta: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    beta: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    sigma: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    group: Mapped[str] = mapped_column(String(20), nullable=False)
    attribute_value: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    expected_reaction: Mapped[str] = mapped_column(Text, default="", nullable=False)
    dynamic_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    runs: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    result: Mapped[str | None] = mapped_column(String(20), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class TestPlanItem(Base):
    __tablename__ = "test_plan_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    family_or_point: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    level: Mapped[str] = mapped_column(String(30), nullable=False)
    test_environment: Mapped[str] = mapped_column(Text, default="", nullable=False)
    models_calibration: Mapped[str] = mapped_column(Text, default="", nullable=False)
    tests_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    responsible: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class TestProtocol(Base):
    __tablename__ = "test_protocols"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    scenario: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    level: Mapped[str] = mapped_column(String(30), nullable=False)
    zone: Mapped[str] = mapped_column(String(20), nullable=False)
    success_criterion: Mapped[str] = mapped_column(Text, default="", nullable=False)
    result: Mapped[str] = mapped_column(String(20), nullable=False)
    failure_factor: Mapped[str] = mapped_column(Text, default="", nullable=False)
    quality_metrics: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    system_version: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    spec_version: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    statement_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    boundary_ref: Mapped[str | None] = mapped_column(String(255), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class ChangeLogEntry(Base):
    __tablename__ = "change_log_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    iteration: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    cause: Mapped[str] = mapped_column(String(30), nullable=False)
    change_description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    scenarios: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    return_stage: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    new_version: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    entry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class OperationalDataCheck(Base):
    __tablename__ = "operational_data_checks"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    condition_cell: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    wc: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    nc: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    trips_in_data: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    nc_ge_nmin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    required_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    targeted_plan: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class CoverageAssessment(Base):
    __tablename__ = "coverage_assessments"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    specification_version: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    cov2: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    covw: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    cov_target: Mapped[float] = mapped_column(Float, default=0.9, nullable=False)
    n_required: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cl: Mapped[float] = mapped_column(Float, default=0.95, nullable=False)
    p_fail: Mapped[float] = mapped_column(Float, default=0.001, nullable=False)
    mtbf_required_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    observations_total: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    delta_k: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    f1: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    p_unseen: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    p_unseen_max: Mapped[float] = mapped_column(Float, default=0.001, nullable=False)
    converged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    computed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
