from typing import Any, Literal

from pydantic import BaseModel, Field


class WorkflowStepOut(BaseModel):
    key: str
    number: int
    title: str
    route: str
    status: Literal["draft", "in_progress", "complete"]
    completed: int
    total: int


class WorkflowSummaryOut(BaseModel):
    steps: list[WorkflowStepOut]
    next_route: str | None = None
    metrics: dict[str, int]


class WorkflowPhaseIn(BaseModel):
    code: str | None = Field(default=None, max_length=50)
    name: str = Field(default="", max_length=255)
    phase_order: int = Field(default=0, ge=0)
    tasks: str = ""
    notes: str = ""


class WorkflowPhasePatch(BaseModel):
    code: str | None = Field(default=None, max_length=50)
    name: str | None = Field(default=None, max_length=255)
    phase_order: int | None = Field(default=None, ge=0)
    tasks: str | None = None
    notes: str | None = None


class WorkflowPhaseOut(BaseModel):
    id: int
    project_id: int
    code: str
    name: str
    phase_order: int
    tasks: str
    notes: str


class WorkflowSystemIn(BaseModel):
    code: str | None = Field(default=None, max_length=50)
    parent_id: int | None = None
    name: str = Field(default="", max_length=255)
    kind: str = Field(default="system", max_length=100)
    notes: str = ""


class WorkflowSystemPatch(BaseModel):
    code: str | None = Field(default=None, max_length=50)
    parent_id: int | None = None
    name: str | None = Field(default=None, max_length=255)
    kind: str | None = Field(default=None, max_length=100)
    notes: str | None = None


class WorkflowSystemOut(BaseModel):
    id: int
    project_id: int
    parent_id: int | None = None
    code: str
    name: str
    kind: str
    notes: str


class WorkflowFunctionIn(BaseModel):
    system_id: int
    name: str = Field(default="", max_length=255)
    tasks: str = ""
    phase_codes: list[str] = Field(default_factory=list)
    parameter_codes: list[str] = Field(default_factory=list)
    sort_order: int = Field(default=0, ge=0)
    notes: str = ""


class WorkflowFunctionPatch(BaseModel):
    system_id: int | None = None
    name: str | None = Field(default=None, max_length=255)
    tasks: str | None = None
    phase_codes: list[str] | None = None
    parameter_codes: list[str] | None = None
    sort_order: int | None = Field(default=None, ge=0)
    notes: str | None = None


class WorkflowFunctionOut(BaseModel):
    id: int
    project_id: int
    system_id: int | None = None
    system_name: str = ""
    code: str
    name: str
    tasks: str
    phase_codes: list[str]
    parameter_codes: list[str]
    sort_order: int
    notes: str


class WorkflowSyncOut(BaseModel):
    created: int
    updated: int
    total: int


CriterionKey = Literal["normative", "dynamic", "technical", "risk"]


class WorkflowCriterionValueOut(BaseModel):
    value: float | None = None
    method: Literal["manual", "calculated"] | None = None
    source: str = ""
    inputs: dict[str, Any] = Field(default_factory=dict)
    outputs: dict[str, Any] = Field(default_factory=dict)
    updated_at: str | None = None


class WorkflowCriterionIn(BaseModel):
    method: Literal["manual", "calculated"] = "manual"
    value: float | None = None
    source: str = ""
    inputs: dict[str, Any] = Field(default_factory=dict)
    model_code: str | None = None


class WorkflowBoundaryPatch(BaseModel):
    condition_operator: Literal[">=", "<=", ">", "<"] | None = None
    rounding_step: float | None = Field(default=None, gt=0)
    notes: str | None = None


class WorkflowBoundaryRowOut(BaseModel):
    id: int
    pair_id: int
    parameter_code: str
    parameter_name: str
    unit: str | None = None
    condition_operator: str
    rounding_step: float
    normative: WorkflowCriterionValueOut
    dynamic: WorkflowCriterionValueOut
    technical: WorkflowCriterionValueOut
    risk: WorkflowCriterionValueOut
    final_value: float | None = None
    determining_criterion: str | None = None
    complete: bool
    notes: str


class WorkflowBoundaryPairOut(BaseModel):
    id: int
    code: str
    function_code: str
    function_name: str
    system_name: str
    phase_code: str
    phase_name: str
    is_active: bool
    rows: list[WorkflowBoundaryRowOut]


class WorkflowBoundaryWorkspaceOut(BaseModel):
    pairs: list[WorkflowBoundaryPairOut]
    metrics: dict[str, int]
    dynamic_models: list[dict[str, str]]
    default_dynamic_model: str
