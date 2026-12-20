from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.classification import ParameterCreate, ParameterOut

ORIGIN_STAGES = (
    "1",
    "2",
    "3",
    "4",
    "5.normative",
    "5.dynamic",
    "5.technical",
    "5.risk",
    "9",
    "10",
    "manual",
)


class EnrichIn(BaseModel):
    parameter: ParameterCreate
    origin_stage: str = Field(max_length=20)
    origin_ref: str | None = Field(default=None, max_length=255)
    reason: str = Field(max_length=5000)
    feedback_to_stage: str | None = Field(default=None, max_length=20)

    @field_validator("origin_stage")
    @classmethod
    def _validate_origin_stage(cls, value: str) -> str:
        value = value.strip()
        if value not in ORIGIN_STAGES:
            raise ValueError("Недопустимый этап происхождения параметра")
        return value

    @field_validator("reason")
    @classmethod
    def _validate_reason(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Укажите причину добавления параметра")
        return value

    @field_validator("origin_ref", "feedback_to_stage")
    @classmethod
    def _strip_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class FeedbackOut(BaseModel):
    id: int
    project_id: int
    from_stage: str
    to_stage: str
    reason: str
    entity_type: str | None
    entity_id: str | None
    status: str
    created_by_id: int
    created_by_name: str | None = None
    created_at: datetime
    resolved_at: datetime | None
    resolved_by_id: int | None
    resolved_by_name: str | None = None


class FeedbackCreate(BaseModel):
    from_stage: str = Field(max_length=20)
    to_stage: str = Field(max_length=20)
    reason: str = Field(max_length=5000)
    entity_type: str | None = Field(default=None, max_length=50)
    entity_id: str | None = Field(default=None, max_length=64)

    @field_validator("from_stage")
    @classmethod
    def _validate_from_stage(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Укажите этап-источник")
        return value

    @field_validator("to_stage")
    @classmethod
    def _validate_to_stage(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Укажите этап-цель")
        return value

    @field_validator("reason")
    @classmethod
    def _validate_reason(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Укажите причину обратной связи")
        return value

    @field_validator("entity_type", "entity_id")
    @classmethod
    def _strip_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class FeedbackUpdate(BaseModel):
    status: Literal["closed"]


class ChangedParameterOut(BaseModel):
    code: str
    name: str
    fields: dict[str, dict[str, Any]]


class ClassificationDiffOut(BaseModel):
    from_version: str
    to_version: str
    added: list[dict[str, Any]]
    removed: list[dict[str, Any]]
    changed: list[ChangedParameterOut]
    change_kind: str


class EnrichOut(BaseModel):
    parameter: ParameterOut
    feedback: FeedbackOut | None
    classification_status: str
