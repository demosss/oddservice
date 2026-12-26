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
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, utcnow


class ArgumentNode(Base):
    __tablename__ = "argument_nodes"
    __table_args__ = (UniqueConstraint("project_id", "code", name="uq_argument_node_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    node_type: Mapped[str] = mapped_column(String(20), default="goal", nullable=False)
    statement: Mapped[str] = mapped_column(Text, default="", nullable=False)
    level: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    supported_by: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    in_context_of: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    aggregation: Mapped[str] = mapped_column(String(20), default="none", nullable=False)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    confidence_justification: Mapped[str] = mapped_column(Text, default="", nullable=False)
    evidence_class: Mapped[str | None] = mapped_column(String(10), nullable=True)
    evidence_ref: Mapped[dict | list | None] = mapped_column(JSON, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class EvidenceItem(Base):
    __tablename__ = "evidence_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    title: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    evidence_class: Mapped[str] = mapped_column(String(10), default="E1", nullable=False)
    source_stage: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    source_form: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    source_ref: Mapped[dict | list | None] = mapped_column(JSON, nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    confidence_justification: Mapped[str] = mapped_column(Text, default="", nullable=False)
    depends_on: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class GapJustification(Base):
    __tablename__ = "gap_justifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    gap_id: Mapped[int | None] = mapped_column(
        ForeignKey("normative_gaps.id", ondelete="SET NULL"), index=True, nullable=True
    )
    ml_function_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    decision: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    criterion: Mapped[str] = mapped_column(Text, default="", nullable=False)
    evidence_ref: Mapped[dict | list | None] = mapped_column(JSON, nullable=True)
    argument_node_code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    regulator_agreed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class SafetyCaseDocument(Base):
    __tablename__ = "safety_case_documents"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    responsible_role: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    source_stage: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    version: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    doc_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class NestingCheck(Base):
    __tablename__ = "nesting_checks"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    element_type: Mapped[str] = mapped_column(String(20), default="section", nullable=False)
    element_code: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    key_attributes: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    approved_parameters: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    nested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    repeated_stages: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class SupervisionAction(Base):
    __tablename__ = "supervision_actions"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    action: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    roles: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class StatControlPeriod(Base):
    __tablename__ = "stat_control_periods"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    specification_version: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    period_label: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    lambda0: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    t_period: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    x_actual: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    expected: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    ucl: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    cusum_c: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    k_value: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    h_value: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    signal: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class ChangeRecord(Base):
    __tablename__ = "change_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    initiator: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    changed_elements: Mapped[str] = mapped_column(Text, default="", nullable=False)
    impact_down: Mapped[str] = mapped_column(Text, default="", nullable=False)
    impact_up: Mapped[str] = mapped_column(Text, default="", nullable=False)
    change_class: Mapped[str] = mapped_column(String(20), default="minor", nullable=False)
    repeated_stages: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    repeated_scenarios: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    version: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    regulator_decision: Mapped[str] = mapped_column(Text, default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
