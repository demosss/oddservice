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


class SystemElement(Base):
    __tablename__ = "system_elements"
    __table_args__ = (UniqueConstraint("project_id", "code", name="uq_system_element_code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False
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
