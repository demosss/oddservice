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


class BoundaryPair(Base):
    __tablename__ = "boundary_pairs"
    __table_args__ = (
        UniqueConstraint(
            "project_id", "function_code", "phase_code", name="uq_boundary_pair"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    function_code: Mapped[str] = mapped_column(String(50), nullable=False)
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    fo_mode: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    correction_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    is_critical: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    priority: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    significant_attributes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    normative_condition_codes: Mapped[list] = mapped_column(
        JSON, default=list, nullable=False
    )
    merged_function_codes: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    assessments: Mapped[list["CriterionAssessment"]] = relationship(
        back_populates="pair", cascade="all, delete-orphan"
    )
    attributes: Mapped[list["BoundaryAttribute"]] = relationship(
        back_populates="pair", cascade="all, delete-orphan"
    )
    ooa_assessment: Mapped["OoaAssessment | None"] = relationship(
        back_populates="pair", cascade="all, delete-orphan", uselist=False
    )
    register_entries: Mapped[list["BoundaryRegisterEntry"]] = relationship(
        back_populates="pair", cascade="all, delete-orphan"
    )
    fo_alignment: Mapped["FoAlignment | None"] = relationship(
        back_populates="pair", cascade="all, delete-orphan", uselist=False
    )


class CriterionAssessment(Base):
    __tablename__ = "criterion_assessments"
    __table_args__ = (
        UniqueConstraint("pair_id", "criterion", name="uq_criterion_assessment_pair"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(
        ForeignKey("boundary_pairs.id", ondelete="CASCADE"), index=True, nullable=False
    )
    criterion: Mapped[str] = mapped_column(String(20), nullable=False)
    parameter_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    threshold_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    threshold_text: Mapped[str | None] = mapped_column(String(255), nullable=True)
    unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    operator: Mapped[str | None] = mapped_column(String(10), nullable=True)
    inputs: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    outputs: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    source_ref: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="draft", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    pair: Mapped[BoundaryPair] = relationship(back_populates="assessments")


class BoundaryAttribute(Base):
    __tablename__ = "boundary_attributes"
    __table_args__ = (
        UniqueConstraint(
            "pair_id",
            "attribute_code",
            "condition_operator",
            name="uq_boundary_attribute",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(
        ForeignKey("boundary_pairs.id", ondelete="CASCADE"), index=True, nullable=False
    )
    attribute_code: Mapped[str] = mapped_column(String(100), nullable=False)
    condition_operator: Mapped[str] = mapped_column(String(10), nullable=False)
    unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    theta_norm: Mapped[float | None] = mapped_column(Float, nullable=True)
    theta_dynamic: Mapped[float | None] = mapped_column(Float, nullable=True)
    theta_technical: Mapped[float | None] = mapped_column(Float, nullable=True)
    theta_risk: Mapped[float | None] = mapped_column(Float, nullable=True)
    theta_final: Mapped[float | None] = mapped_column(Float, nullable=True)
    theta_oa: Mapped[float | None] = mapped_column(Float, nullable=True)
    k_star: Mapped[str | None] = mapped_column(String(20), nullable=True)
    rounding_step: Mapped[float] = mapped_column(Float, default=0.05, nullable=False)
    sources: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    criterion_details: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    oa_condition: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    steps: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    pair: Mapped[BoundaryPair] = relationship(back_populates="attributes")


class OoaAssessment(Base):
    __tablename__ = "ooa_assessments"
    __table_args__ = (
        UniqueConstraint("pair_id", name="uq_ooa_assessment_pair"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(
        ForeignKey("boundary_pairs.id", ondelete="CASCADE"), index=True, nullable=False
    )
    event_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    control_config: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    ksr_calc: Mapped[str] = mapped_column(Text, default="", nullable=False)
    ksr_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    mvr_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    delta_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    transfer_time_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    ooa: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    mode: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    v_lim: Mapped[float | None] = mapped_column(Float, nullable=True)
    inputs: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    pair: Mapped[BoundaryPair] = relationship(back_populates="ooa_assessment")


class BoundaryRegisterEntry(Base):
    __tablename__ = "boundary_register"
    __table_args__ = (
        UniqueConstraint(
            "pair_id",
            "attribute_code",
            "condition_operator",
            name="uq_boundary_register_entry",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(
        ForeignKey("boundary_pairs.id", ondelete="CASCADE"), index=True, nullable=False
    )
    attribute_code: Mapped[str] = mapped_column(String(100), nullable=False)
    condition_operator: Mapped[str] = mapped_column(String(10), nullable=False)
    theta_star: Mapped[float | None] = mapped_column(Float, nullable=True)
    k_star: Mapped[str | None] = mapped_column(String(20), nullable=True)
    boundary_class: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    buffer_beta: Mapped[float | None] = mapped_column(Float, nullable=True)
    theta_pred: Mapped[float | None] = mapped_column(Float, nullable=True)
    hysteresis_h: Mapped[float | None] = mapped_column(Float, nullable=True)
    theta_return: Mapped[float | None] = mapped_column(Float, nullable=True)
    strategy: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    control_method: Mapped[str] = mapped_column(Text, default="", nullable=False)
    measure: Mapped[str] = mapped_column(Text, default="", nullable=False)
    observability_ok: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    traceability: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    pair: Mapped[BoundaryPair] = relationship(back_populates="register_entries")


class FoAlignment(Base):
    __tablename__ = "fo_alignment"
    __table_args__ = (UniqueConstraint("pair_id", name="uq_fo_alignment_pair"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(
        ForeignKey("boundary_pairs.id", ondelete="CASCADE"), index=True, nullable=False
    )
    fo_mode: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    boundary_mode: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    discrepancy: Mapped[str] = mapped_column(Text, default="", nullable=False)
    decision: Mapped[str] = mapped_column(Text, default="", nullable=False)
    conditions: Mapped[str] = mapped_column(Text, default="", nullable=False)
    target_stage: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    done: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    pair: Mapped[BoundaryPair] = relationship(back_populates="fo_alignment")
