from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class FunctionCreate(BaseModel):
    code: str | None = None
    name: str = ""
    tasks: str = ""
    norm_requirement_code: str | None = None
    is_critical: bool = False
    phase_codes: list[str] = Field(default_factory=list)
    implementation_stages: dict[str, str] = Field(
        default_factory=lambda: {
            "obtain": "А",
            "analyze": "А",
            "decide": "А",
            "execute": "А",
        }
    )
    supervision: str = ""
    mode: str = "ВЫКЛ"
    depends_on: list[str] = Field(default_factory=list)
    typical_function: str = ""
    notes: str = ""
    sort_order: int = 0


class FunctionUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    tasks: str | None = None
    norm_requirement_code: str | None = None
    is_critical: bool | None = None
    phase_codes: list[str] | None = None
    implementation_stages: dict[str, str] | None = None
    supervision: str | None = None
    mode: str | None = None
    depends_on: list[str] | None = None
    typical_function: str | None = None
    notes: str | None = None
    sort_order: int | None = None


class FunctionOut(BaseModel):
    id: int
    project_id: int
    code: str
    name: str
    tasks: str
    norm_requirement_code: str | None
    is_critical: bool
    phase_codes: list[str]
    implementation_stages: dict[str, str]
    supervision: str
    mode: str
    depends_on: list[str]
    typical_function: str
    notes: str
    sort_order: int
    created_at: str | None = None
    updated_at: str | None = None


class SystemElementCreate(BaseModel):
    code: str | None = None
    name: str = ""
    kind: str = ""
    is_external: bool = False
    power_source: str = ""
    comm_channel: str = ""
    notes: str = ""


class SystemElementUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    kind: str | None = None
    is_external: bool | None = None
    power_source: str | None = None
    comm_channel: str | None = None
    notes: str | None = None


class SystemElementOut(BaseModel):
    id: int
    project_id: int
    code: str
    name: str
    kind: str
    is_external: bool
    power_source: str
    comm_channel: str
    notes: str


class PathSetCreate(BaseModel):
    function_code: str = ""
    agent: str = "A"
    set_number: int | None = None
    elements: list[str] = Field(default_factory=list)
    redundancy: int = 1
    stability_method: str = ""
    designer_requirement: str = ""
    notes: str = ""


class PathSetUpdate(BaseModel):
    function_code: str | None = None
    agent: str | None = None
    set_number: int | None = None
    elements: list[str] | None = None
    redundancy: int | None = None
    stability_method: str | None = None
    designer_requirement: str | None = None
    notes: str | None = None


class PathSetOut(BaseModel):
    id: int
    project_id: int
    function_code: str
    agent: str
    agent_label: str
    set_number: int
    elements: list[str]
    common_element: str
    redundancy: int
    stability_method: str
    designer_requirement: str
    notes: str


class PathSetViolationOut(BaseModel):
    function_code: str
    function_name: str
    kind: str
    message: str
    redundancy: int | None = None


class PathSetCheckOut(BaseModel):
    critical_count: int
    violations: list[PathSetViolationOut]
    ok: bool


class ControlLinkCreate(BaseModel):
    number: int | None = None
    kind: str = "control"
    from_agent: str = ""
    to_agent: str = ""
    content: str = ""
    channel: str = ""
    l95_sec: float | None = None
    bandwidth_mbps: float | None = None
    availability_eta: float | None = None


class ControlLinkUpdate(BaseModel):
    number: int | None = None
    kind: str | None = None
    from_agent: str | None = None
    to_agent: str | None = None
    content: str | None = None
    channel: str | None = None
    l95_sec: float | None = None
    bandwidth_mbps: float | None = None
    availability_eta: float | None = None


class ControlLinkOut(BaseModel):
    id: int
    project_id: int
    number: int
    kind: str
    kind_label: str
    from_agent: str
    to_agent: str
    content: str
    channel: str
    l95_sec: float | None
    bandwidth_mbps: float | None
    availability_eta: float | None


class ChannelAdmissibilityCreate(BaseModel):
    phase_code: str = ""
    channel: str = ""
    l95_sec: float | None = None
    bandwidth_mbps: float | None = None
    availability_eta: float | None = None
    nu_from_center_allowed: bool = False
    ku_with_center_supervision_allowed: bool = False
    backup_channel: str = ""
    notes: str = ""


class ChannelAdmissibilityUpdate(BaseModel):
    phase_code: str | None = None
    channel: str | None = None
    l95_sec: float | None = None
    bandwidth_mbps: float | None = None
    availability_eta: float | None = None
    nu_from_center_allowed: bool | None = None
    ku_with_center_supervision_allowed: bool | None = None
    backup_channel: str | None = None
    notes: str | None = None


class ChannelAdmissibilityOut(BaseModel):
    id: int
    project_id: int
    phase_code: str
    channel: str
    l95_sec: float | None
    bandwidth_mbps: float | None
    availability_eta: float | None
    nu_from_center_allowed: bool
    ku_with_center_supervision_allowed: bool
    backup_channel: str
    notes: str


class MeasurementSources(BaseModel):
    main: str = ""
    backup: list[str] = Field(default_factory=list)


class MeasurementUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sources: MeasurementSources | None = None
    accuracy_operating: str | None = None
    update_rate_hz: float | None = None
    latency_sec: float | None = None
    receiver: str | None = None
    forecast_horizon_sec: float | None = None
    surrogate: str | None = None
    control_by_phase: dict[str, str] | None = None
    expansion_measure: str | None = None


class MeasurementItemOut(BaseModel):
    id: int
    code: str
    name: str
    layer_code: str
    is_significant: bool
    measurement: dict[str, Any]
    missing: list[str]
    missing_labels: list[str]
    complete: bool


class MeasurementGapOut(BaseModel):
    parameter_id: int
    parameter_code: str
    parameter_name: str
    missing: list[str]
    labels: list[str]
    message: str


class Stage4CriterionOut(BaseModel):
    code: str
    title: str
    passed: bool
    message: str


class Stage4ProgressOut(BaseModel):
    stage: str
    status: str
    version: str | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None


class Stage4SummaryOut(BaseModel):
    progress: Stage4ProgressOut
    criteria: list[Stage4CriterionOut]
    approved: bool
    path_set_check: PathSetCheckOut
    measurement_gaps: list[MeasurementGapOut]
    thresholds: dict[str, float]
    metrics: dict[str, Any]


class Stage4ApproveOut(BaseModel):
    stage: str
    status: str
    version: str | None = None
    criteria: list[Stage4CriterionOut]
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: datetime | None = None
    updated_at: datetime | None = None
