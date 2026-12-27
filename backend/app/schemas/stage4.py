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
    fo_violations: list[dict[str, Any]] = Field(default_factory=list)
    workload: dict[str, Any] = Field(default_factory=dict)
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


# ---------------------------------------------------------------------------
# Матрица ФО₀ (форма 4.7)
# ---------------------------------------------------------------------------


class FoCellUpdate(BaseModel):
    agent: str | None = None
    mode: str | None = None
    backup_agent: str | None = None
    max_norm_mode: str | None = None
    correction: str | None = None
    lnrn: str | None = None
    da: str | None = None
    notes: str | None = None


class FoCellOut(BaseModel):
    id: int
    project_id: int
    function_code: str
    phase_code: str
    agent: str
    agent_label: str
    mode: str
    backup_agent: str
    max_norm_mode: str | None = None
    violation_code: str | None = None
    violation_label: str | None = None
    correction: str
    lnrn: str
    da: str | None = None
    da_label: str | None = None
    notes: str
    is_stale: bool = False
    codes: list[str] = Field(default_factory=list)
    messages: list[str] = Field(default_factory=list)
    updated_at: str | None = None


class FoViolationOut(BaseModel):
    function_code: str
    phase_code: str
    codes: list[str]
    messages: list[str]


class FoValidateOut(BaseModel):
    violations: list[FoViolationOut]
    ok: bool


class FoGenerateOut(BaseModel):
    created: int


# ---------------------------------------------------------------------------
# Нагрузка оператора (форма 4.8)
# ---------------------------------------------------------------------------


class WorkloadPhaseCreate(BaseModel):
    phase_code: str = ""
    t_hours: float = 0.0
    responsible_post: str = ""
    f6_mode: str = "ВЫКЛ"
    omega: float | None = None
    tau_hours: float = 0.0
    notes: str = ""


class WorkloadPhaseUpdate(BaseModel):
    phase_code: str | None = None
    t_hours: float | None = None
    responsible_post: str | None = None
    f6_mode: str | None = None
    omega: float | None = None
    tau_hours: float | None = None
    notes: str | None = None


class WorkloadPhaseOut(BaseModel):
    id: int
    project_id: int
    phase_code: str
    t_hours: float
    responsible_post: str
    f6_mode: str
    omega: float | None = None
    omega_effective: float
    t_omega: float
    tau_hours: float
    notes: str


class WorkloadSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    p: float | None = None
    q: float | None = None
    N: int | None = None
    T: float | None = None
    w_star: float | None = None
    p_star: float | None = None
    discrete_tasks: list[float] | None = None
    dispatch_schedule: str | None = None


class WorkloadSummaryOut(BaseModel):
    phases: list[dict[str, Any]]
    T: float
    sum_t_omega: float
    sum_tau: float
    discrete_tasks: list[float]
    W_bar: float
    N: int
    n_w_bar: float
    N_max: int
    P: float
    p: float
    p_star: float
    w_star: float
    q: float
    rho: float
    rho_ok: bool
    n_w_bar_le_w_star: bool
    p_le_p_star: bool
    o8_passed: bool
    dispatch_allowed: bool
    dispatch_schedule: str
    o8_satisfied: bool
    warnings: list[str]
    settings: dict[str, Any]


# ---------------------------------------------------------------------------
# Внешние системы ПУЭ (форма 4.9)
# ---------------------------------------------------------------------------


class ExternalSystemCreate(BaseModel):
    name: str = ""
    functions: list[str] = Field(default_factory=list)
    phases: list[str] = Field(default_factory=list)
    condition_expression: dict[str, Any] | None = None
    pathset_share: float | None = None
    role: str = ""
    notes: str = ""


class ExternalSystemUpdate(BaseModel):
    name: str | None = None
    functions: list[str] | None = None
    phases: list[str] | None = None
    condition_expression: dict[str, Any] | None = None
    pathset_share: float | None = None
    role: str | None = None
    notes: str | None = None


class ExternalSystemOut(BaseModel):
    id: int
    project_id: int
    name: str
    functions: list[str]
    phases: list[str]
    condition_expression: dict[str, Any] | None = None
    pathset_share: float
    role: str
    role_label: str
    role_meaning: str
    notes: str


# ---------------------------------------------------------------------------
# Режим эксплуатации (форма 4.10)
# ---------------------------------------------------------------------------


class OperationModeCreate(BaseModel):
    phase_code: str = ""
    function_modes: dict[str, str] = Field(default_factory=dict)
    lnrn: str = ""
    responsible_for_vehicle: str = ""
    onboard_requirements: str = ""
    external_requirements: str = ""
    compliance_norm: str = ""
    notes: str = ""


class OperationModeUpdate(BaseModel):
    phase_code: str | None = None
    function_modes: dict[str, str] | None = None
    lnrn: str | None = None
    responsible_for_vehicle: str | None = None
    onboard_requirements: str | None = None
    external_requirements: str | None = None
    compliance_norm: str | None = None
    notes: str | None = None


class OperationModeOut(BaseModel):
    id: int
    project_id: int
    phase_code: str
    function_modes: dict[str, str]
    lnrn: str
    l_level: int | None = None
    r_level: int | None = None
    responsible_for_vehicle: str
    onboard_requirements: str
    external_requirements: str
    compliance_norm: str
    notes: str


# ---------------------------------------------------------------------------
# Экспертная проверка (форма 4.11)
# ---------------------------------------------------------------------------


class Stage4ReviewCreate(BaseModel):
    expert: str = ""
    remark: str = ""
    remark_type: str = "other"
    action: str = ""
    return_step: str = ""
    status: str = "open"


class Stage4ReviewUpdate(BaseModel):
    expert: str | None = None
    remark: str | None = None
    remark_type: str | None = None
    action: str | None = None
    return_step: str | None = None
    status: str | None = None


class Stage4ReviewOut(BaseModel):
    id: int
    project_id: int
    stage: str
    expert: str
    remark: str
    remark_type: str
    remark_type_label: str
    action: str
    return_step: str
    status: str
    status_label: str
    created_at: str | None = None
    closed_at: str | None = None


class FunctionParametersUpdate(BaseModel):
    parameter_codes: list[str] = Field(default_factory=list)


class FunctionParameterOut(BaseModel):
    code: str
    name: str
    definition: str | None
    data_type: str
    unit: str | None
    level: int
    applicable: bool
    mean_score: float | None = None
    is_significant: bool = False


class ExpertRoundOut(BaseModel):
    id: int
    classification_id: int
    function_id: int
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
