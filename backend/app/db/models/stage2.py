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


class NormativeGroup(Base):
    __tablename__ = "normative_groups"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    transport_kind: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    class_code: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    vehicle_type: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    purpose: Mapped[str] = mapped_column(Text, default="", nullable=False)
    area: Mapped[str] = mapped_column(Text, default="", nullable=False)
    allowed_modes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    crew_info: Mapped[str] = mapped_column(Text, default="", nullable=False)
    control_center_role: Mapped[str] = mapped_column(Text, default="", nullable=False)
    cutoff_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class NormativeDocument(Base):
    __tablename__ = "normative_documents"
    __table_args__ = (
        UniqueConstraint("project_id", "number", name="uq_normative_document_number"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(Text, default="", nullable=False)
    hierarchy_level: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    publisher: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    edition: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    effective_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    for_harmonization: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    provisions_total: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    provisions_declarative: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    inclusion_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    included: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    source_file_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_file_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    source_file_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    source_file_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    analysis_status: Mapped[str] = mapped_column(String(20), default="not_started", nullable=False)
    analysis_message: Mapped[str] = mapped_column(Text, default="", nullable=False)
    analyzed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    processing_status: Mapped[str] = mapped_column(String(20), default="not_started", nullable=False)
    processing_message: Mapped[str] = mapped_column(Text, default="", nullable=False)
    extracted_text_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class DocumentAnalysisRun(Base):
    __tablename__ = "document_analysis_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    document_id: Mapped[int] = mapped_column(
        ForeignKey("normative_documents.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    options: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    current_step: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    progress_message: Mapped[str] = mapped_column(Text, default="", nullable=False)
    result: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    error: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class NormativeRequirement(Base):
    __tablename__ = "normative_requirements"
    __table_args__ = (
        UniqueConstraint("project_id", "code", name="uq_normative_requirement_code"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    document_id: Mapped[int | None] = mapped_column(
        ForeignKey("normative_documents.id", ondelete="SET NULL"), index=True, nullable=True
    )
    source_edition: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    source_point: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    modality: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    addressee: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    action: Mapped[str] = mapped_column(Text, default="", nullable=False)
    condition_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    condition_expression: Mapped[dict | list | None] = mapped_column(JSON, nullable=True)
    category: Mapped[str] = mapped_column(String(2), default="Б", nullable=False)
    requirement_type: Mapped[str] = mapped_column(String(20), default="condition", nullable=False)
    category_d_basis: Mapped[str | None] = mapped_column(Text, nullable=True)
    processing_result: Mapped[str] = mapped_column(String(30), default="new", nullable=False)
    function_agent: Mapped[str | None] = mapped_column(String(255), nullable=True)
    org_details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    candidate_attributes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    details: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class NormativeStatement(Base):
    __tablename__ = "normative_statements"
    __table_args__ = (
        UniqueConstraint("project_id", "code", name="uq_normative_statement_code"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    requirement_id: Mapped[int | None] = mapped_column(
        ForeignKey("normative_requirements.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    expression: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    modes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    scope_functions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    scope_phases: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    boundary_class: Mapped[str] = mapped_column(String(20), default="жёсткая", nullable=False)
    implicit_thresholds: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    statement_kind: Mapped[str] = mapped_column(String(20), default="accepting", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class NormativeGap(Base):
    __tablename__ = "normative_gaps"
    __table_args__ = (UniqueConstraint("project_id", "code", name="uq_normative_gap_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    requirement_id: Mapped[int | None] = mapped_column(
        ForeignKey("normative_requirements.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    obstacle: Mapped[str] = mapped_column(Text, default="", nullable=False)
    assumption: Mapped[str] = mapped_column(Text, default="", nullable=False)
    assumption_agreed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    impact: Mapped[str] = mapped_column(Text, default="", nullable=False)
    decision: Mapped[str] = mapped_column(String(30), default="replacement", nullable=False)
    proposal: Mapped[str] = mapped_column(Text, default="", nullable=False)
    tod_exclusions: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="open", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class Stakeholder(Base):
    __tablename__ = "stakeholders"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    source: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    power: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    legitimacy: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    urgency: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    significance: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    stakeholder_class: Mapped[str] = mapped_column(
        String(20), default="background", nullable=False
    )
    required_views: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    questions: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class DoubleCodingEntry(Base):
    __tablename__ = "double_coding_entries"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "requirement_id", name="uq_double_coding_requirement"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    requirement_id: Mapped[int] = mapped_column(
        ForeignKey("normative_requirements.id", ondelete="CASCADE"), index=True, nullable=False
    )
    coder1_category: Mapped[str] = mapped_column(String(2), nullable=False)
    coder2_category: Mapped[str] = mapped_column(String(2), nullable=False)
    match: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )
