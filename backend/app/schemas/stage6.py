from typing import Any

from pydantic import BaseModel, Field


class DegradationEventCreate(BaseModel):
    code: str | None = None
    group: str = ""
    name: str = ""
    failed_elements: list[str] = Field(default_factory=list)
    detection_method: str = ""
    affected_functions: list[str] = Field(default_factory=list)
    phase_codes: list[str] = Field(default_factory=list)
    consequence_cascade: str = ""
    severity_s: int = 1
    occurrence_o: int = 1
    detection_d: int = 1
    nud_type: str | None = None
    nud_agent: str | None = None
    reaction: str | None = None
    event_class: str | None = None
    notes: str | None = ""


class DegradationEventUpdate(BaseModel):
    code: str | None = None
    group: str | None = None
    name: str | None = None
    failed_elements: list[str] | None = None
    detection_method: str | None = None
    affected_functions: list[str] | None = None
    phase_codes: list[str] | None = None
    consequence_cascade: str | None = None
    severity_s: int | None = None
    occurrence_o: int | None = None
    detection_d: int | None = None
    nud_type: str | None = None
    nud_agent: str | None = None
    reaction: str | None = None
    event_class: str | None = None
    notes: str | None = None


class DegradationEventOut(BaseModel):
    id: int
    project_id: int
    code: str
    group: str
    group_label: str = ""
    name: str
    failed_elements: list[str] = Field(default_factory=list)
    detection_method: str = ""
    affected_functions: list[str] = Field(default_factory=list)
    phase_codes: list[str] = Field(default_factory=list)
    consequence_cascade: str = ""
    severity_s: int
    occurrence_o: int
    detection_d: int
    rpn: int
    priority: str
    priority_label: str = ""
    nud_type: str | None = None
    nud_label: str = ""
    nud_agent: str | None = None
    reaction: str | None = None
    reaction_label: str = ""
    event_class: str | None = None
    notes: str = ""
    created_at: str | None = None
    updated_at: str | None = None


class CoverageOut(BaseModel):
    path_sets_count: int
    elements_total: int
    elements: list[str] = Field(default_factory=list)
    covered_elements: list[str] = Field(default_factory=list)
    uncovered_elements: list[str] = Field(default_factory=list)
    complete: bool = False
    events_count: int = 0


class DegradedCharacteristicCreate(BaseModel):
    state_code: str = ""
    event_codes: list[str] = Field(default_factory=list)
    function_code: str = ""
    remaining_path_set: str = ""
    range_value: float | None = None
    accuracy_value: float | None = None
    delay_value: float | None = None
    single_sensor_factor: float = 1.0
    double_failure_common_cause: bool = False
    is_significant: bool = False
    lambda_i: float | None = None
    lambda_j: float | None = None
    t_operation: float | None = None
    p_star: float | None = None
    notes: str | None = ""


class DegradedCharacteristicUpdate(BaseModel):
    state_code: str | None = None
    event_codes: list[str] | None = None
    function_code: str | None = None
    remaining_path_set: str | None = None
    range_value: float | None = None
    accuracy_value: float | None = None
    delay_value: float | None = None
    single_sensor_factor: float | None = None
    double_failure_common_cause: bool | None = None
    is_significant: bool | None = None
    lambda_i: float | None = None
    lambda_j: float | None = None
    t_operation: float | None = None
    p_star: float | None = None
    notes: str | None = None


class DegradedCharacteristicOut(BaseModel):
    id: int
    project_id: int
    state_code: str
    event_codes: list[str] = Field(default_factory=list)
    function_code: str
    remaining_path_set: str = ""
    range_value: float | None = None
    accuracy_value: float | None = None
    delay_value: float | None = None
    single_sensor_factor: float
    double_failure_prob: float | None = None
    double_failure_common_cause: bool = False
    is_significant: bool = False
    lambda_i: float | None = None
    lambda_j: float | None = None
    t_operation: float | None = None
    p_star: float | None = None
    notes: str = ""
    updated_at: str | None = None


class RodAssessmentCreate(BaseModel):
    state_code: str = ""
    event_codes: list[str] = Field(default_factory=list)
    function_code: str = ""
    phase_code: str = ""
    recalculated_threshold: float | None = None
    rule_expression: dict[str, Any] | None = None
    mode: str = "КУ"
    ooa_in_rod: bool = False
    boundary_class: str = ""
    strategy: str = ""
    rod_empty: bool = False
    reaction: str = "continue_rod"
    required_fallback: str = ""
    functioning_functions: list[str] = Field(default_factory=list)
    requirement_ref: str = ""
    notes: str | None = ""


class RodAssessmentUpdate(BaseModel):
    state_code: str | None = None
    event_codes: list[str] | None = None
    function_code: str | None = None
    phase_code: str | None = None
    recalculated_threshold: float | None = None
    rule_expression: dict[str, Any] | None = None
    mode: str | None = None
    ooa_in_rod: bool | None = None
    boundary_class: str | None = None
    strategy: str | None = None
    rod_empty: bool | None = None
    reaction: str | None = None
    required_fallback: str | None = None
    functioning_functions: list[str] | None = None
    requirement_ref: str | None = None
    notes: str | None = None


class RodAssessmentOut(BaseModel):
    id: int
    project_id: int
    state_code: str
    event_codes: list[str] = Field(default_factory=list)
    function_code: str
    phase_code: str
    recalculated_threshold: float | None = None
    rule_expression: dict[str, Any] | None = None
    mode: str
    ooa_in_rod: bool = False
    boundary_class: str = ""
    strategy: str = ""
    rod_empty: bool = False
    monotonicity_ok: bool | None = None
    composition_ok: bool | None = None
    reaction: str
    reaction_label: str = ""
    required_fallback: str = ""
    functioning_functions: list[str] = Field(default_factory=list)
    requirement_ref: str = ""
    notes: str = ""
    updated_at: str | None = None


class RodCheckOut(BaseModel):
    monotonicity_ok: bool
    composition_ok: bool
    violations: list[dict[str, Any]] = Field(default_factory=list)
    monotonicity_violations: list[dict[str, Any]] = Field(default_factory=list)
    composition_violations: list[dict[str, Any]] = Field(default_factory=list)
    states_count: int = 0
    checked_monotonicity_pairs: int = 0
    checked_composition_states: int = 0


class RecoveryConditionCreate(BaseModel):
    event_code: str = ""
    return_condition_text: str = ""
    t_rec_sec: float = 0.0
    hysteresis: float = 0.0
    confirmation_who: str = ""
    notes: str | None = ""


class RecoveryConditionUpdate(BaseModel):
    event_code: str | None = None
    return_condition_text: str | None = None
    t_rec_sec: float | None = None
    hysteresis: float | None = None
    confirmation_who: str | None = None
    notes: str | None = None


class RecoveryConditionOut(BaseModel):
    id: int
    project_id: int
    event_code: str
    return_condition_text: str = ""
    t_rec_sec: float
    hysteresis: float
    confirmation_who: str = ""
    notes: str = ""
    updated_at: str | None = None


class DetectorCreate(BaseModel):
    code: str | None = None
    quantity: str = ""
    source1_sigma: float | None = None
    source2_sigma: float | None = None
    alpha: float | None = None
    n_consecutive: int | None = None
    tick_sec: float | None = None
    drift_rate: float | None = None
    width_margin: float | None = None
    mvr_sec: float | None = None
    delta_sec: float | None = None
    requirement_text: str = ""
    notes: str | None = ""


class DetectorUpdate(BaseModel):
    code: str | None = None
    quantity: str | None = None
    source1_sigma: float | None = None
    source2_sigma: float | None = None
    alpha: float | None = None
    n_consecutive: int | None = None
    tick_sec: float | None = None
    drift_rate: float | None = None
    width_margin: float | None = None
    mvr_sec: float | None = None
    delta_sec: float | None = None
    requirement_text: str | None = None
    notes: str | None = None


class DetectorOut(BaseModel):
    id: int
    project_id: int
    code: str
    quantity: str = ""
    source1_sigma: float
    source2_sigma: float
    alpha: float
    n_consecutive: int
    tick_sec: float
    drift_rate: float
    threshold_value: float
    detection_time_sec: float
    drift_at_detection: float
    width_margin: float | None = None
    mvr_sec: float | None = None
    delta_sec: float | None = None
    mvr_plus_delta_sec: float | None = None
    condition_ok: bool | None = None
    width_margin_ok: bool | None = None
    requirement_text: str = ""
    notes: str = ""
    updated_at: str | None = None


class IndicatorCreate(BaseModel):
    transition: str = ""
    intensity_per_hour: float = 0.0
    source: str = ""
    notes: str | None = ""


class IndicatorUpdate(BaseModel):
    transition: str | None = None
    intensity_per_hour: float | None = None
    source: str | None = None
    notes: str | None = None


class IndicatorOut(BaseModel):
    id: int
    project_id: int
    transition: str
    intensity_per_hour: float
    source: str = ""
    notes: str = ""
    updated_at: str | None = None


class MarkovOut(BaseModel):
    t_end: float
    lambda_: float | None = Field(default=None, alias="lambda")
    mu: float | None = None
    nu: float | None = None
    xi: float | None = None
    probabilities: dict[str, float] = Field(default_factory=dict)
    p0: float | None = None
    p1: float | None = None
    p2: float | None = None
    p3: float | None = None
    p_fallback: float | None = None
    expected_transitions: float | None = None
    probability_sum: float | None = None
    formula: str = ""

    model_config = {"populate_by_name": True}


class Stage6ReviewCreate(BaseModel):
    expert: str = ""
    remark: str = ""
    remark_type: str = "other"
    action: str = ""
    return_step: str = ""
    status: str = "open"


class Stage6ReviewUpdate(BaseModel):
    expert: str | None = None
    remark: str | None = None
    remark_type: str | None = None
    action: str | None = None
    return_step: str | None = None
    status: str | None = None


class Stage6ReviewOut(BaseModel):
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


class Stage6SummaryOut(BaseModel):
    events_count: int
    coverage: dict[str, Any] = Field(default_factory=dict)
    degraded_count: int = 0
    significant_double_failures: int = 0
    rod_count: int = 0
    recovery_count: int = 0
    detectors_count: int = 0
    detectors_ok_count: int = 0
    indicators_count: int = 0
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    rod_check: dict[str, Any] = Field(default_factory=dict)
    markov: dict[str, Any] | None = None
    markov_missing: list[str] = Field(default_factory=list)
    defaults: dict[str, Any] = Field(default_factory=dict)
    expert_reviews_count: int = 0
    open_reviews_count: int = 0
    approved: bool = False
    progress: dict[str, Any] = Field(default_factory=dict)
    expert_questions: list[dict[str, str]] = Field(default_factory=list)


class Stage6ApproveOut(BaseModel):
    stage: str
    status: str
    version: str | None = None
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None
