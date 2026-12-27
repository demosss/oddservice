from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class ClassificationCreate(BaseModel):
    name: str = Field(max_length=255)
    mode: Literal["empty", "template", "import", "copy"] = "empty"
    transport_profile_id: int | None = None
    source_classification_id: int | None = None
    payload: Any | None = None


class ClassificationUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=255)


class ParameterCreate(BaseModel):
    code: str = Field(max_length=100)
    layer_code: str | None = None
    level: int = 1
    parent_id: int | None = None
    name: str = Field(max_length=255)
    transport_scope: list[str] = Field(default_factory=list)
    data_type: str = "num"
    unit: str | None = None
    value_domain: dict = Field(default_factory=dict)
    use_in_situations: bool = False
    dataset_granularity: str = "scene"
    assignment_method: str = "restrictive"
    typical_functions: str | None = None
    definition: str | None = None
    is_calculated: bool = False
    calc_formula: str | None = None
    calc_inputs: list[str] = Field(default_factory=list)
    empirical_source: str | None = None
    relative_error: float | None = None
    influence_functions: str | None = None
    measurement: dict = Field(default_factory=dict)
    origin_stage: str | None = None
    origin_ref: str | None = None
    is_significant: bool = False
    significance_score: float | None = None


class ParameterUpdate(BaseModel):
    code: str | None = Field(default=None, max_length=100)
    layer_code: str | None = None
    level: int | None = None
    parent_id: int | None = None
    name: str | None = Field(default=None, max_length=255)
    transport_scope: list[str] | None = None
    data_type: str | None = None
    unit: str | None = None
    value_domain: dict | None = None
    use_in_situations: bool | None = None
    dataset_granularity: str | None = None
    assignment_method: str | None = None
    typical_functions: str | None = None
    definition: str | None = None
    is_calculated: bool | None = None
    calc_formula: str | None = None
    calc_inputs: list[str] | None = None
    empirical_source: str | None = None
    relative_error: float | None = None
    influence_functions: str | None = None
    measurement: dict | None = None
    origin_stage: str | None = None
    origin_ref: str | None = None
    is_significant: bool | None = None
    significance_score: float | None = None


class ParameterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    classification_id: int
    code: str
    layer_code: str
    level: int
    parent_id: int | None
    name: str
    transport_scope: list[str]
    data_type: str
    unit: str | None
    value_domain: dict
    use_in_situations: bool
    dataset_granularity: str
    assignment_method: str
    typical_functions: str | None
    definition: str | None
    is_calculated: bool
    calc_formula: str | None
    calc_inputs: list[str]
    empirical_source: str | None
    relative_error: float | None
    influence_functions: str | None
    measurement: dict
    origin_stage: str | None
    origin_ref: str | None
    is_significant: bool
    significance_score: float | None
    created_at: datetime
    updated_at: datetime


class ClassificationOut(BaseModel):
    id: int
    project_id: int
    name: str
    transport_profile_id: int
    transport_profile_code: str
    transport_profile_name: str
    version: str
    status: str
    extension_rule: str | None = None
    parameters_count: int
    published_at: datetime | None
    created_at: datetime
    updated_at: datetime
    parent_classification_id: int | None


class ClassificationDetail(ClassificationOut):
    parameters: list[ParameterOut]
    pending_changes: bool


class PublishIn(BaseModel):
    note: str = Field(default="", max_length=5000)
    basis: str = Field(default="", max_length=5000)


class PublishOut(BaseModel):
    version: str
    status: str
    published_at: datetime | None
    change_kind: str


class VersionOut(BaseModel):
    id: int
    version: str
    created_at: datetime
    change_note: str
    basis: str
    change_reason: str
    approved_by_name: str | None
    parameters_count: int
    is_current: bool


class VersionSnapshotOut(BaseModel):
    version: str
    snapshot: dict
