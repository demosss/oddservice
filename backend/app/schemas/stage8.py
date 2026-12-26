from typing import Any

from pydantic import BaseModel, Field


class SpecificationCreate(BaseModel):
    ontology_version: str | None = None
    assignment_method: str | None = None
    change_kind: str = "patch"
    change_note: str = ""
    generate_from_stages: bool = False


class SpecificationUpdate(BaseModel):
    ontology_version: str | None = None
    assignment_method: str | None = None
    change_kind: str | None = None
    change_note: str | None = None


class SpecStatementCreate(BaseModel):
    code: str | None = None
    function_code: str = ""
    phase_code: str = ""
    kind: str = ""
    mode: str | None = None
    expression: dict[str, Any] | None = None
    boundary_class: str = ""
    strategy: str = ""
    control_method: str = ""
    source_ref: dict[str, Any] | None = None
    justification: str = ""


class SpecStatementUpdate(BaseModel):
    code: str | None = None
    function_code: str | None = None
    phase_code: str | None = None
    kind: str | None = None
    mode: str | None = None
    expression: dict[str, Any] | None = None
    boundary_class: str | None = None
    strategy: str | None = None
    control_method: str | None = None
    source_ref: dict[str, Any] | None = None
    justification: str | None = None


class SpecStatementOut(BaseModel):
    id: int
    specification_id: int
    pair_id: int | None = None
    code: str
    function_code: str
    phase_code: str
    kind: str
    kind_label: str = ""
    mode: str | None = None
    expression: dict[str, Any] | None = None
    boundary_class: str = ""
    strategy: str = ""
    control_method: str = ""
    source_ref: dict[str, Any] | None = None
    justification: str = ""
    position: int = 0
    updated_at: str | None = None


class SpecificationOut(BaseModel):
    id: int
    project_id: int
    version: str
    ontology_version: str
    status: str
    status_label: str = ""
    assignment_method: str
    assignment_method_label: str = ""
    change_kind: str
    change_kind_label: str = ""
    change_note: str = ""
    version_rule: str = ""
    created_by_id: int | None = None
    created_by_name: str | None = None
    approved_by_id: int | None = None
    approved_by_name: str | None = None
    created_at: str | None = None
    updated_at: str | None = None
    published_at: str | None = None
    statements_count: int = 0
    checks_run: bool = False
    checks_passed: bool = False
    checks_current: bool = False
    statements: list[SpecStatementOut] | None = None


class SpecificationCreatedOut(SpecificationOut):
    warnings: list[str] = Field(default_factory=list)


class ViolationOut(BaseModel):
    number: int = 0
    group: str
    group_label: str = ""
    scope: int = 0
    object: str = ""
    statement_codes: list[str] = Field(default_factory=list)
    pair: str | None = None
    violation: str = ""
    error_kind: str = ""
    error_kind_label: str = ""
    decision: str = ""
    return_stage: int | None = None
    new_version: str | None = None
    status: str = "open"


class CheckGroupOut(BaseModel):
    group: str
    label: str = ""
    scope: int = 0
    violations_count: int = 0
    passed: bool = True


class KappaPairOut(BaseModel):
    pair: str
    required: int = 0
    covered: int = 0
    missing: list[str] = Field(default_factory=list)


class CheckSummaryOut(BaseModel):
    fingerprint: str = ""
    specification_version: str = ""
    ontology_version: str = ""
    statements_count: int = 0
    pairs_count: int = 0
    kappa_spec: float | None = None
    kappa_required: int = 0
    kappa_covered: int = 0
    kappa_pairs: list[KappaPairOut] = Field(default_factory=list)
    open_count: int = 0
    fixed_count: int = 0
    warnings: list[str] = Field(default_factory=list)
    groups: list[CheckGroupOut] = Field(default_factory=list)


class AutoCheckReportOut(BaseModel):
    id: int
    specification_id: int
    specification_version: str
    run_at: str | None = None
    passed: bool
    is_current: bool = False
    results: list[ViolationOut] = Field(default_factory=list)
    summary: CheckSummaryOut = Field(default_factory=CheckSummaryOut)
    created_by_id: int | None = None
    created_by_name: str | None = None


class Stage8SummaryOut(BaseModel):
    has_specification: bool
    versions_count: int = 0
    has_draft: bool = False
    published_version: str | None = None
    pending_approval_version: str | None = None
    latest_released_version: str | None = None
    active_ontology_version: str | None = None
    pairs_count: int = 0
    specification: SpecificationOut | None = None
    checks_run: bool = False
    checks_passed: bool = False
    checks_current: bool = False
    violations_count: int = 0
    kappa_spec: float | None = None
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    approved: bool = False
    approved_at: str | None = None
    version: str | None = None
    monitor_count: int = 0
    recorded_data_count: int = 0
    views_count: int = 0
    metrics_count: int = 0
    measure_effects_count: int = 0
    measure_effects_paid_back: int = 0
    approval_remarks_count: int = 0
    open_approval_remarks: int = 0


class SpecificationCompareOut(BaseModel):
    from_version: str
    to_version: str
    ontology_version: str
    added: list[str] = Field(default_factory=list)
    removed: list[str] = Field(default_factory=list)
    changed: list[dict[str, Any]] = Field(default_factory=list)


class MonitorConfigCreate(BaseModel):
    statement_id: int | None = None
    parameter_code: str = ""
    source: str = ""
    error_value: float | None = None
    frequency_hz: float | None = None
    fuzzy_support_low: float | None = None
    fuzzy_support_high: float | None = None
    fuzzy_core_low: float | None = None
    fuzzy_core_high: float | None = None
    lambda_out: float | None = None
    lambda_in: float | None = None
    forecast_horizon_sec: float | None = None
    reaction: str = ""
    request_rule: str = ""
    tick_sec: float | None = None
    notes: str = ""


class MonitorConfigUpdate(BaseModel):
    statement_id: int | None = None
    parameter_code: str | None = None
    source: str | None = None
    error_value: float | None = None
    frequency_hz: float | None = None
    fuzzy_support_low: float | None = None
    fuzzy_support_high: float | None = None
    fuzzy_core_low: float | None = None
    fuzzy_core_high: float | None = None
    lambda_out: float | None = None
    lambda_in: float | None = None
    forecast_horizon_sec: float | None = None
    reaction: str | None = None
    request_rule: str | None = None
    tick_sec: float | None = None
    notes: str | None = None


class MonitorConfigOut(BaseModel):
    id: int
    project_id: int
    specification_id: int
    statement_id: int | None = None
    statement_code: str | None = None
    statement_kind: str | None = None
    statement_kind_label: str | None = None
    parameter_code: str = ""
    source: str = ""
    error_value: float = 0.0
    frequency_hz: float | None = None
    fuzzy_support_low: float | None = None
    fuzzy_support_high: float | None = None
    fuzzy_core_low: float | None = None
    fuzzy_core_high: float | None = None
    lambda_out: float | None = None
    lambda_in: float | None = None
    thresholds_valid: bool | None = None
    forecast_horizon_sec: float | None = None
    reaction: str = ""
    request_rule: str = ""
    tick_sec: float | None = None
    notes: str = ""
    updated_at: str | None = None


class MonitorGenerateOut(BaseModel):
    created: list[MonitorConfigOut] = Field(default_factory=list)
    skipped: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    monitor: list[MonitorConfigOut] = Field(default_factory=list)


class RecordedDataCreate(BaseModel):
    group: str = ""
    composition: str = ""
    frequency: str = ""
    spec_version: str = ""
    monitor_version: str = ""
    purpose: str = ""
    retention: str = ""
    notes: str = ""


class RecordedDataUpdate(BaseModel):
    group: str | None = None
    composition: str | None = None
    frequency: str | None = None
    spec_version: str | None = None
    monitor_version: str | None = None
    purpose: str | None = None
    retention: str | None = None
    notes: str | None = None


class RecordedDataOut(BaseModel):
    id: int
    project_id: int
    specification_id: int
    group: str
    group_label: str = ""
    composition: str = ""
    frequency: str = ""
    spec_version: str = ""
    monitor_version: str = ""
    purpose: str = ""
    retention: str = ""
    notes: str = ""
    updated_at: str | None = None


class ViewGenerateIn(BaseModel):
    view_type: str
    side: str | None = None
    template: str | None = None
    note: str = ""


class GeneratedViewOut(BaseModel):
    id: int
    project_id: int
    specification_id: int
    view_type: str
    view_type_label: str = ""
    side: str = ""
    side_label: str = ""
    template: str = ""
    template_version: str = ""
    spec_version: str = ""
    generated_at: str | None = None
    note: str = ""
    payload: dict[str, Any] = Field(default_factory=dict)
    content_md: str = ""


class MetricOut(BaseModel):
    id: int
    project_id: int
    specification_id: int
    specification_version: str | None = None
    ontology_version: str | None = None
    condition_key: str
    navigation_share: float = 0.0
    oa_length_pct: float = 0.0
    oa_time_pct: float = 0.0
    n_ho: int = 0
    max_continuous_oa_sec: float = 0.0
    p_x: float = 0.0
    expected_metric: float | None = None
    expected_n_ho: float | None = None
    expected_oa_time_share: float | None = None
    exposure: float | None = None
    avg_mu: float | None = None
    targets: dict[str, Any] = Field(default_factory=dict)
    goals_met: bool = False
    condition_goals_met: bool = False
    computed_at: str | None = None
    notes: str = ""


class MeasureEffectCreate(BaseModel):
    name: str = ""
    condition_key: str = ""
    delta_rho: float
    t_year_hours: float
    c_hour: float
    k_costs: float
    determining_criterion: str | None = None
    notes: str = ""


class MeasureEffectUpdate(BaseModel):
    name: str | None = None
    condition_key: str | None = None
    delta_rho: float | None = None
    t_year_hours: float | None = None
    c_hour: float | None = None
    k_costs: float | None = None
    determining_criterion: str | None = None
    notes: str | None = None


class MeasureEffectOut(BaseModel):
    id: int
    project_id: int
    name: str
    condition_key: str = ""
    delta_rho: float = 0.0
    t_year_hours: float = 0.0
    c_hour: float = 0.0
    k_costs: float = 0.0
    eta: float | None = None
    paid_back: bool = False
    goal_met: bool = False
    determining_criterion: str | None = None
    notes: str = ""
    updated_at: str | None = None


class ApprovalRemarkCreate(BaseModel):
    side: str = ""
    view: str = ""
    remark: str = ""
    remark_type: str = "form"
    action: str = ""
    return_step: str = ""
    status: str = "open"


class ApprovalRemarkUpdate(BaseModel):
    side: str | None = None
    view: str | None = None
    remark: str | None = None
    remark_type: str | None = None
    action: str | None = None
    return_step: str | None = None
    status: str | None = None


class ApprovalRemarkOut(BaseModel):
    id: int
    project_id: int
    stage: str = "8"
    side: str = ""
    side_label: str = ""
    view: str = ""
    view_label: str | None = None
    remark: str = ""
    remark_type: str = "form"
    remark_type_label: str = ""
    action: str = ""
    return_step: str = ""
    status: str = "open"
    status_label: str = ""
    created_at: str | None = None
    closed_at: str | None = None


class Stage8ApproveOut(BaseModel):
    stage: str = "8"
    status: str
    version: str = "1.0.0"
    specification_id: int | None = None
    specification_version: str | None = None
    ontology_version: str | None = None
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None
