from typing import Any

from pydantic import BaseModel, Field


class PueCellCreate(BaseModel):
    phase_code: str = ""
    situation_text: str = ""
    function_code: str = ""
    agent: str = ""
    mode_area: str = "ooa"
    system_mode: str = ""
    ksr_system_sec: float | None = None
    notes: str | None = ""


class PueCellUpdate(BaseModel):
    phase_code: str | None = None
    situation_text: str | None = None
    function_code: str | None = None
    agent: str | None = None
    mode_area: str | None = None
    system_mode: str | None = None
    ksr_system_sec: float | None = None
    notes: str | None = None


class PueCellOut(BaseModel):
    id: int
    project_id: int
    phase_code: str
    situation_text: str = ""
    function_code: str
    agent: str = ""
    mode_area: str
    mode_area_label: str = ""
    system_mode: str = ""
    ksr_system_sec: float | None = None
    y1_ok: bool = True
    y2_ok: bool = True
    notes: str = ""
    updated_at: str | None = None


class PueComposeOut(BaseModel):
    cells: list[PueCellOut] = Field(default_factory=list)
    violations: list[dict[str, Any]] = Field(default_factory=list)
    y1_ok: bool = False
    y2_ok: bool = False
    groups: list[dict[str, Any]] = Field(default_factory=list)
    phases_count: int = 0
    cells_count: int = 0


class TmrModelOut(BaseModel):
    beta0: float
    beta1: float
    beta2: float
    beta3: float
    sigma: float
    q: float
    delta_sec: float
    t_per_sec: float
    preliminary_mvr_sec: float
    q_hard: float


class TmrModelUpdate(BaseModel):
    beta0: float | None = None
    beta1: float | None = None
    beta2: float | None = None
    beta3: float | None = None
    sigma: float | None = None
    q: float | None = None


class TmrMeasurementCreate(BaseModel):
    factors: dict[str, Any] = Field(default_factory=dict)
    trials: int = 0
    median_sec: float | None = None
    empirical_quantile_sec: float | None = None
    accepted_mvr_sec: float | None = None
    delta_sec: float | None = None
    q: float | None = None
    notes: str | None = ""


class TmrMeasurementUpdate(BaseModel):
    factors: dict[str, Any] | None = None
    trials: int | None = None
    median_sec: float | None = None
    empirical_quantile_sec: float | None = None
    accepted_mvr_sec: float | None = None
    delta_sec: float | None = None
    q: float | None = None
    notes: str | None = None


class TmrMeasurementOut(BaseModel):
    id: int
    project_id: int
    factors: dict[str, Any] = Field(default_factory=dict)
    trials: int
    median_sec: float | None = None
    empirical_quantile_sec: float | None = None
    model_mvr_sec: float | None = None
    model_mvr_raw_sec: float | None = None
    ln_mvr: float | None = None
    z_q: float | None = None
    x_type: int = 0
    x_load: int = 0
    accepted_mvr_sec: float | None = None
    delta_sec: float | None = None
    preliminary_mvr_sec: float | None = None
    exceeds_preliminary: bool | None = None
    q: float = 0.95
    notes: str = ""
    created_at: str | None = None
    updated_at: str | None = None


class FallbackStateCreate(BaseModel):
    code: str | None = None
    name: str = ""
    level: str = "mrc"
    phase_codes: list[str] = Field(default_factory=list)
    required_functions: list[str] = Field(default_factory=list)
    time_to_reach_sec: float | None = None
    hold_time_sec: float | None = None
    next_on_expiry: str = ""
    independent_functions_ok: bool = True
    notes: str | None = ""


class FallbackStateUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    level: str | None = None
    phase_codes: list[str] | None = None
    required_functions: list[str] | None = None
    time_to_reach_sec: float | None = None
    hold_time_sec: float | None = None
    next_on_expiry: str | None = None
    independent_functions_ok: bool | None = None
    notes: str | None = None


class FallbackStateOut(BaseModel):
    id: int
    project_id: int
    code: str
    name: str
    level: str
    level_label: str = ""
    phase_codes: list[str] = Field(default_factory=list)
    required_functions: list[str] = Field(default_factory=list)
    time_to_reach_sec: float | None = None
    hold_time_sec: float | None = None
    next_on_expiry: str = ""
    independent_functions_ok: bool = True
    notes: str = ""
    updated_at: str | None = None


class FallbackCheckOut(BaseModel):
    ok: bool
    phases: list[dict[str, Any]] = Field(default_factory=list)
    violations: list[dict[str, Any]] = Field(default_factory=list)
    states_count: int = 0
    events_uncovered: list[str] = Field(default_factory=list)


class AutomatonTransitionCreate(BaseModel):
    number: int | None = None
    from_state: str = ""
    to_state: str = ""
    condition_text: str = ""
    condition_expr: dict[str, Any] | None = None
    timer_name: str = ""
    min_time_sec: float = 0.0
    action: str = ""
    human_confirmation: bool = False
    automaton_scope: str = "ТС"
    enabled: bool = True
    notes: str | None = ""


class AutomatonTransitionUpdate(BaseModel):
    number: int | None = None
    from_state: str | None = None
    to_state: str | None = None
    condition_text: str | None = None
    condition_expr: dict[str, Any] | None = None
    timer_name: str | None = None
    min_time_sec: float | None = None
    action: str | None = None
    human_confirmation: bool | None = None
    automaton_scope: str | None = None
    enabled: bool | None = None
    notes: str | None = None


class AutomatonTransitionOut(BaseModel):
    id: int
    project_id: int
    number: int
    from_state: str
    to_state: str
    condition_text: str = ""
    condition_expr: dict[str, Any] | None = None
    timer_name: str = ""
    min_time_sec: float = 0.0
    action: str = ""
    human_confirmation: bool = False
    automaton_scope: str = "ТС"
    enabled: bool = True
    notes: str = ""
    updated_at: str | None = None


class TransitionValidateOut(BaseModel):
    valid: bool
    violations: list[dict[str, Any]] = Field(default_factory=list)
    transitions_count: int = 0
    states: list[str] = Field(default_factory=list)


class KsrStatesOut(BaseModel):
    states: dict[str, float | None] = Field(default_factory=dict)
    targets: list[str] = Field(default_factory=list)
    transitions_count: int = 0
    formula: str = ""


class RequestPointCreate(BaseModel):
    boundary_or_state: str = ""
    pair_id: int | None = None
    v: float = 0.0
    d_rs: float = 0.0
    t_per: float = 0.0
    ksr_sec: float | None = None
    mvr_sec: float | None = None
    delta_sec: float | None = None
    measure: str = ""
    notes: str | None = ""


class RequestPointUpdate(BaseModel):
    boundary_or_state: str | None = None
    pair_id: int | None = None
    v: float | None = None
    d_rs: float | None = None
    t_per: float | None = None
    ksr_sec: float | None = None
    mvr_sec: float | None = None
    delta_sec: float | None = None
    measure: str | None = None
    notes: str | None = None


class RequestPointOut(BaseModel):
    id: int
    project_id: int
    boundary_or_state: str = ""
    pair_id: int | None = None
    v: float
    d_rs: float
    t_per: float
    d_req: float | None = None
    ksr_sec: float | None = None
    mvr_plus_delta_sec: float | None = None
    satisfied: bool | None = None
    measure: str = ""
    notes: str = ""
    updated_at: str | None = None


class RequestPointComputeIn(BaseModel):
    v: float
    mvr_sec: float | None = None
    delta_sec: float | None = None
    t_per: float
    d_rs: float
    ksr_sec: float | None = None


class RequestPointComputedOut(BaseModel):
    v: float
    mvr_sec: float
    delta_sec: float
    mvr_plus_delta_sec: float
    t_per_sec: float
    d_rs_m: float
    reaction_distance_m: float
    transfer_distance_m: float
    maneuver_distance_m: float
    d_req_m: float
    ksr_sec: float | None = None
    satisfied: bool | None = None
    transfer_ok: bool | None = None
    formula: str = ""
    substitution: str = ""


class FormalCheckReportOut(BaseModel):
    id: int
    project_id: int
    automaton: str
    property_code: str
    property_text: str = ""
    result: bool
    counterexample: str = ""
    fix: str = ""
    rechecked: bool = False
    checked_at: str | None = None
    name: str = ""
    details: str = ""


class FormalCheckManualIn(BaseModel):
    automaton: str = "ТС"
    property_code: str = ""
    property_text: str = ""
    result: bool = False
    counterexample: str = ""
    fix: str = ""
    rechecked: bool = False



# ---------------------------------------------------------------------------
# Шаг 7.7. Карта ОЭП (форма 7.7)
# ---------------------------------------------------------------------------


class MapSettingsOut(BaseModel):
    map_cell_size: float
    target_oa_share: float | None = None
    condition_keys: list[str] = Field(default_factory=list)
    condition_keys_source: str = "stage3"
    l_min: float


class MapSettingsUpdate(BaseModel):
    map_cell_size: float | None = None
    target_oa_share: float | None = None
    condition_keys: list[str] | None = None


class MapBuildIn(BaseModel):
    condition_key: str = ""
    cell_size: float | None = None


class MapCellOut(BaseModel):
    id: int
    project_id: int
    condition_key: str
    start_pos: float
    end_pos: float
    length: float
    phase_code: str = ""
    section_code: str | None = None
    node_code: str | None = None
    mode: str
    mode_label: str = ""
    v_lim: float | None = None
    request_point: float | None = None
    time_sec: float | None = None
    created_at: str | None = None


class MapCellUpdate(BaseModel):
    mode: str | None = None
    v_lim: float | None = None
    request_point: float | None = None


class OaShareOut(BaseModel):
    id: int | None = None
    project_id: int
    condition_key: str
    has_map: bool = False
    rho_time: float = 0.0
    rho_length: float = 0.0
    target_rho: float | None = None
    target_defined: bool = False
    n_ho: int = 0
    n_transitions: int = 0
    meets_target: bool = False
    total_length: float = 0.0
    total_time_sec: float = 0.0
    cells_count: int = 0
    notes: str = ""
    updated_at: str | None = None


class MapBuildOut(BaseModel):
    condition_key: str
    cell_size: float
    l_min: float
    cells: list[MapCellOut] = Field(default_factory=list)
    share: OaShareOut
    removed_short: list[dict[str, Any]] = Field(default_factory=list)
    kept_short: list[dict[str, Any]] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class OaShareComputeIn(BaseModel):
    condition_key: str | None = None


# ---------------------------------------------------------------------------
# Шаг 7.8. Доля ОА и меры расширения (форма 7.8)
# ---------------------------------------------------------------------------


class ExpansionMeasureCreate(BaseModel):
    condition_key: str = ""
    section_label: str = ""
    k_star: str = ""
    measure: str = ""
    expected_effect: str = ""
    addressee: str = ""
    status: str = "proposed"
    notes: str | None = ""


class ExpansionMeasureUpdate(BaseModel):
    condition_key: str | None = None
    section_label: str | None = None
    k_star: str | None = None
    measure: str | None = None
    expected_effect: str | None = None
    addressee: str | None = None
    status: str | None = None
    notes: str | None = None


class ExpansionMeasureOut(BaseModel):
    id: int
    project_id: int
    condition_key: str
    section_label: str = ""
    k_star: str = ""
    k_star_label: str = ""
    measure: str = ""
    expected_effect: str = ""
    addressee: str = ""
    addressee_label: str = ""
    status: str = "proposed"
    status_label: str = ""
    notes: str = ""
    updated_at: str | None = None


# ---------------------------------------------------------------------------
# Шаг 7.9. Требования к центру управления, ЧМИ и связи (форма 7.9)
# ---------------------------------------------------------------------------


class Stage7RequirementCreate(BaseModel):
    group: str = ""
    requirement: str = ""
    justification: str = ""
    comm_quality_level: int | None = None
    allowed_phases: list[str] = Field(default_factory=list)
    alternative: str | None = ""
    notes: str | None = ""


class Stage7RequirementUpdate(BaseModel):
    group: str | None = None
    requirement: str | None = None
    justification: str | None = None
    comm_quality_level: int | None = None
    allowed_phases: list[str] | None = None
    alternative: str | None = None
    notes: str | None = None


class Stage7RequirementOut(BaseModel):
    id: int
    project_id: int
    number: int
    group: str
    group_label: str = ""
    requirement: str = ""
    justification: str = ""
    comm_quality_level: int | None = None
    allowed_phases: list[str] = Field(default_factory=list)
    alternative: str = ""
    notes: str = ""
    updated_at: str | None = None


class CommCheckOut(BaseModel):
    ok: bool = False
    levels: list[dict[str, Any]] = Field(default_factory=list)
    gaps: list[int] = Field(default_factory=list)
    messages: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Шаг 7.10. Экспертиза и утверждение (форма 7.10)
# ---------------------------------------------------------------------------


class Stage7ReviewCreate(BaseModel):
    expert: str = ""
    remark: str = ""
    remark_type: str = "other"
    action: str | None = ""
    return_step: str | None = ""
    status: str = "open"


class Stage7ReviewUpdate(BaseModel):
    expert: str | None = None
    remark: str | None = None
    remark_type: str | None = None
    action: str | None = None
    return_step: str | None = None
    status: str | None = None


class Stage7ReviewOut(BaseModel):
    id: int
    project_id: int
    stage: str
    expert: str
    remark: str
    remark_type: str
    remark_type_label: str = ""
    action: str = ""
    return_step: str = ""
    status: str
    status_label: str = ""
    created_at: str | None = None
    closed_at: str | None = None


class Stage7ApproveOut(BaseModel):
    stage: str
    status: str
    version: str
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None


# ---------------------------------------------------------------------------
# Сводка этапа 7
# ---------------------------------------------------------------------------


class Stage7SummaryOut(BaseModel):
    pue_cells_count: int = 0
    y1_ok: bool = False
    y2_ok: bool = False
    tmr_count: int = 0
    accepted_mvr_sec: float | None = None
    mvr_sec: float = 0.0
    delta_sec: float = 0.0
    mvr_plus_delta_sec: float = 0.0
    preliminary_mvr_sec: float = 0.0
    fallback_count: int = 0
    fallback_check: dict[str, Any] = Field(default_factory=dict)
    transitions_count: int = 0
    states: list[str] = Field(default_factory=list)
    ksr_states: dict[str, float | None] = Field(default_factory=dict)
    request_points_count: int = 0
    request_points_ok: int = 0
    formal_checks_count: int = 0
    formal_checks_passed: int = 0
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    defaults: dict[str, Any] = Field(default_factory=dict)
    conditions: list[OaShareOut] = Field(default_factory=list)
    map_cells_count: int = 0
    expansion_measures_count: int = 0
    requirements_count: int = 0
    comm_check: CommCheckOut = Field(default_factory=CommCheckOut)
    expert_reviews_count: int = 0
    open_reviews_count: int = 0
    expert_questions: list[dict[str, Any]] = Field(default_factory=list)
    approved: bool = False
    progress: dict[str, Any] = Field(default_factory=dict)
