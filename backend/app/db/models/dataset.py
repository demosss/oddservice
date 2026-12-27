from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, utcnow


class DatasetSpec(Base):
    __tablename__ = "dataset_specs"

    id: Mapped[int] = mapped_column(primary_key=True)
    function_id: Mapped[int] = mapped_column(
        ForeignKey("functions.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    taxonomy_name: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    temporal_extent: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    spatial_extent: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    measurement_values: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    settings: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )


class DatasetObjectClass(Base):
    __tablename__ = "dataset_object_classes"
    __table_args__ = (
        UniqueConstraint("function_id", "code", name="uq_dataset_object_class"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    function_id: Mapped[int] = mapped_column(
        ForeignKey("functions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    geometry: Mapped[str] = mapped_column(String(20), default="bbox", nullable=False)
    sotif_class: Mapped[str] = mapped_column(String(50), default="unknown", nullable=False)
    p_star: Mapped[float | None] = mapped_column(Float, nullable=True)
    alpha: Mapped[float | None] = mapped_column(Float, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class DatasetSituation(Base):
    __tablename__ = "dataset_situations"
    __table_args__ = (
        UniqueConstraint(
            "function_id", "phase_code", "signature", name="uq_dataset_situation"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    function_id: Mapped[int] = mapped_column(
        ForeignKey("functions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    phase_code: Mapped[str] = mapped_column(String(50), nullable=False)
    signature: Mapped[str] = mapped_column(String(64), nullable=False)
    code: Mapped[str] = mapped_column(String(1000), nullable=False)
    values: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_excluded: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    exclusion_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    requirements: Mapped[list["DatasetRequirement"]] = relationship(
        back_populates="situation", cascade="all, delete-orphan"
    )


class DatasetRequirement(Base):
    __tablename__ = "dataset_requirements"
    __table_args__ = (
        UniqueConstraint("situation_id", "object_class_id", name="uq_dataset_requirement"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    situation_id: Mapped[int] = mapped_column(
        ForeignKey("dataset_situations.id", ondelete="CASCADE"), index=True, nullable=False
    )
    object_class_id: Mapped[int] = mapped_column(
        ForeignKey("dataset_object_classes.id", ondelete="CASCADE"), index=True, nullable=False
    )
    base_sotif_class: Mapped[str] = mapped_column(String(50), nullable=False)
    final_sotif_class: Mapped[str] = mapped_column(String(50), nullable=False)
    applied_rules: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    p_star: Mapped[float] = mapped_column(Float, nullable=False)
    alpha: Mapped[float] = mapped_column(Float, nullable=False)
    n_min: Mapped[int] = mapped_column(Integer, nullable=False)
    n_train: Mapped[int] = mapped_column(Integer, nullable=False)
    g_min: Mapped[int] = mapped_column(Integer, nullable=False)
    g_train: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow, nullable=False
    )

    situation: Mapped[DatasetSituation] = relationship(back_populates="requirements")
