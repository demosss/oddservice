from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, utcnow


class Classification(Base):
    __tablename__ = "classifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    transport_profile_id: Mapped[int] = mapped_column(
        ForeignKey("transport_profiles.id"), index=True, nullable=False
    )
    version: Mapped[str] = mapped_column(String(20), default="1.0.0", nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="draft", nullable=False)
    extension_rule: Mapped[str | None] = mapped_column(Text, nullable=True)
    parent_classification_id: Mapped[int | None] = mapped_column(
        ForeignKey("classifications.id"), nullable=True
    )
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    project: Mapped["Project"] = relationship(back_populates="classifications")  # noqa: F821
    transport_profile: Mapped["TransportProfile"] = relationship()  # noqa: F821
    parameters: Mapped[list["Parameter"]] = relationship(
        back_populates="classification", cascade="all, delete-orphan"
    )
    versions: Mapped[list["ClassificationVersion"]] = relationship(
        back_populates="classification", cascade="all, delete-orphan"
    )


class ClassificationVersion(Base):
    __tablename__ = "classification_versions"

    id: Mapped[int] = mapped_column(primary_key=True)
    classification_id: Mapped[int] = mapped_column(
        ForeignKey("classifications.id", ondelete="CASCADE"), index=True, nullable=False
    )
    version: Mapped[str] = mapped_column(String(20), nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    change_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    change_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    basis: Mapped[str] = mapped_column(Text, default="", nullable=False)
    approved_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    classification: Mapped[Classification] = relationship(back_populates="versions")


class Parameter(Base):
    __tablename__ = "parameters"
    __table_args__ = (UniqueConstraint("classification_id", "code", name="uq_parameter_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    classification_id: Mapped[int] = mapped_column(
        ForeignKey("classifications.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(100), nullable=False)
    layer_code: Mapped[str] = mapped_column(String(50), default="", nullable=False)
    level: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("parameters.id"), index=True, nullable=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    transport_scope: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    data_type: Mapped[str] = mapped_column(String(20), default="num", nullable=False)
    unit: Mapped[str | None] = mapped_column(String(50), nullable=True)
    value_domain: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    use_in_situations: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    dataset_granularity: Mapped[str] = mapped_column(String(20), default="scene", nullable=False)
    assignment_method: Mapped[str] = mapped_column(String(20), default="restrictive", nullable=False)
    typical_functions: Mapped[str | None] = mapped_column(Text, nullable=True)
    definition: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_calculated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    calc_formula: Mapped[str | None] = mapped_column(Text, nullable=True)
    calc_inputs: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    empirical_source: Mapped[str | None] = mapped_column(Text, nullable=True)
    relative_error: Mapped[float | None] = mapped_column(Float, nullable=True)
    influence_functions: Mapped[str | None] = mapped_column(Text, nullable=True)
    measurement: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    origin_stage: Mapped[str | None] = mapped_column(String(20), nullable=True)
    origin_ref: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_significant: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    significance_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    classification: Mapped[Classification] = relationship(back_populates="parameters")
