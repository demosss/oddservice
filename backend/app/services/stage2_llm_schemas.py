import json
from typing import Any

from pydantic import BaseModel, Field, field_validator


def _parse_json_field(value: Any) -> Any:
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return {}
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return value
    return value


def _string_list_field(value: Any) -> Any:
    if isinstance(value, str):
        return [item.strip() for item in value.split(",") if item.strip()]
    return value


class DocumentMetadataDraft(BaseModel):
    title: str = ""
    hierarchy_level: int = 1
    publisher: str = ""
    edition: str = ""
    effective_date: str | None = None
    provisions_total: int = 0
    provisions_declarative: int = 0
    inclusion_reason: str = ""
    for_harmonization: bool = False


class RequirementDraft(BaseModel):
    source_point: str = ""
    source_block: str = ""
    modality: str = ""
    addressee: str = ""
    action: str = ""
    condition_text: str = ""
    category: str = "Б"
    requirement_type: str = "condition"
    category_d_basis: str = ""
    function_agent: str = ""
    org_details: dict[str, Any] | None = None
    candidate_attributes: list[str] = Field(default_factory=list)
    notes: str = ""

    @field_validator("candidate_attributes", mode="before")
    @classmethod
    def _validate_candidates(cls, value: Any) -> Any:
        return _string_list_field(value)

    @field_validator("org_details", mode="before")
    @classmethod
    def _validate_org_details(cls, value: Any) -> Any:
        return _parse_json_field(value)


class RequirementExtraction(BaseModel):
    requirements: list[RequirementDraft] = Field(default_factory=list)


class CodingItem(BaseModel):
    requirement_code: str
    category: str = "Б"


class CodingBatch(BaseModel):
    items: list[CodingItem] = Field(default_factory=list)


class ImplicitThresholdDraft(BaseModel):
    name: str = ""
    meaning: str = ""
    stage: str = "5"


class StatementDraft(BaseModel):
    requirement_code: str
    expression: dict[str, Any] = Field(default_factory=dict)
    modes: list[str] = Field(default_factory=list)
    scope_functions: list[str] = Field(default_factory=list)
    boundary_class: str = "жёсткая"
    statement_kind: str = "accepting"
    implicit_thresholds: list[ImplicitThresholdDraft] = Field(default_factory=list)
    notes: str = ""

    @field_validator("expression", mode="before")
    @classmethod
    def _validate_expression(cls, value: Any) -> Any:
        return _parse_json_field(value)

    @field_validator("modes", "scope_functions", mode="before")
    @classmethod
    def _validate_lists(cls, value: Any) -> Any:
        return _string_list_field(value)


class StatementBatch(BaseModel):
    statements: list[StatementDraft] = Field(default_factory=list)


class GapDraft(BaseModel):
    requirement_code: str
    obstacle: str = ""
    assumption: str = ""
    impact: str = ""
    decision: str = "assumption"
    proposal: str = ""
    tod_exclusions: list[Any] = Field(default_factory=list)

    @field_validator("tod_exclusions", mode="before")
    @classmethod
    def _validate_exclusions(cls, value: Any) -> Any:
        if isinstance(value, str):
            return [value] if value.strip() else []
        return value


class GapBatch(BaseModel):
    gaps: list[GapDraft] = Field(default_factory=list)


__all__ = [
    "CodingBatch",
    "CodingItem",
    "DocumentMetadataDraft",
    "GapBatch",
    "GapDraft",
    "ImplicitThresholdDraft",
    "RequirementDraft",
    "RequirementExtraction",
    "StatementBatch",
    "StatementDraft",
]
