from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class StageCriterionOut(BaseModel):
    code: str
    title: str
    passed: bool
    message: str


class StageProgressOut(BaseModel):
    stage: str
    status: str
    criteria: list[StageCriterionOut] | None = None
    approved_by_id: int | None = None
    approved_at: datetime | None = None
    updated_at: datetime | None = None


class Stage1OverviewOut(BaseModel):
    classification_missing: bool = False
    classification_id: int | None = None
    classification_version: str | None = None
    classification_status: str | None = None
    extension_rule: str | None = None
    progress: StageProgressOut
    criteria: list[StageCriterionOut]
    kappa: dict[str, Any]
    checklists_count: int
    hazardous_count: int
    rounds: list[dict[str, Any]]


class ChecklistItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    checklist_id: int
    number: int
    text: str
    answer: str | None
    parameter_code: str | None
    justification: str | None
    expert: str | None
    updated_at: datetime


class ChecklistOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    classification_id: int
    project_id: int
    title: str
    source: str
    sort_order: int
    created_at: datetime
    items: list[ChecklistItemOut] = Field(default_factory=list)


class ChecklistItemIn(BaseModel):
    number: int | None = None
    text: str = ""
    answer: str | None = None
    parameter_code: str | None = None
    justification: str | None = None
    expert: str | None = None


class ChecklistCreate(BaseModel):
    title: str = ""
    source: str = ""
    items: list[ChecklistItemIn] = Field(default_factory=list)


class ChecklistUpdate(BaseModel):
    title: str | None = None
    source: str | None = None


class ChecklistItemUpdate(BaseModel):
    number: int | None = None
    text: str | None = None
    answer: str | None = None
    parameter_code: str | None = None
    justification: str | None = None
    expert: str | None = None


class HazardousConditionCreate(BaseModel):
    number: int | None = None
    conditions: list[dict[str, Any]] = Field(default_factory=list)
    constraint_text: str = ""
    mechanism: str = ""
    justification: str = ""
    source: str = ""


class HazardousConditionUpdate(BaseModel):
    number: int | None = None
    conditions: list[dict[str, Any]] | None = None
    constraint_text: str | None = None
    mechanism: str | None = None
    justification: str | None = None
    source: str | None = None


class HazardousConditionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    classification_id: int
    number: int
    conditions: list[dict[str, Any]]
    constraint_text: str
    mechanism: str
    justification: str
    source: str
    created_at: datetime
    updated_at: datetime


class ExpertRoundOut(BaseModel):
    id: int
    classification_id: int
    round_number: int
    status: str
    m: int
    n: int
    kendall_w: float | None
    chi_square: float | None
    p_value: float | None
    decision: str | None
    closed_at: datetime | None
    created_by_id: int | None
    created_at: datetime


class ExpertScoreIn(BaseModel):
    parameter_code: str = ""
    score: int | None = None
    comment: str | None = None


class ExpertScoresIn(BaseModel):
    expert_name: str = ""
    scores: list[ExpertScoreIn] = Field(default_factory=list)


class ExpertScoreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    round_id: int
    expert_name: str
    parameter_code: str
    score: int
    comment: str | None
    created_at: datetime


class ExpertRoundExpertOut(BaseModel):
    expert_name: str
    scores: list[ExpertScoreOut]
    completed: bool


class ExpertRoundDetailOut(ExpertRoundOut):
    parameters: list[dict[str, Any]]
    experts: list[ExpertRoundExpertOut]
    progress: dict[str, int]


class ExpertRoundParameterOut(BaseModel):
    code: str
    name: str
    mean_score: float | None
    is_significant: bool


class ExpertRoundCloseOut(BaseModel):
    kendall_w: float
    chi_square: float
    p_value: float
    decision: str
    m: int
    n: int
    parameters: list[ExpertRoundParameterOut]
    protocol: dict[str, Any]


class ExtensionRuleIn(BaseModel):
    extension_rule: str = ""
