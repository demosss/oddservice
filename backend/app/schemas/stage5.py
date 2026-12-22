from typing import Any

from pydantic import BaseModel, Field


class Stage5PairOut(BaseModel):
    id: int
    project_id: int
    code: str
    function_code: str
    function_name: str = ""
    phase_code: str
    phase_name: str = ""
    fo_mode: str
    correction_code: str | None = None
    is_critical: bool
    priority: int
    priority_label: str = ""
    significant_attributes: list[str] = Field(default_factory=list)
    normative_condition_codes: list[str] = Field(default_factory=list)
    merged_function_codes: list[str] = Field(default_factory=list)
    notes: str = ""
    sort_order: int = 0
    criteria: dict[str, Any] = Field(default_factory=dict)
    created_at: str | None = None
    updated_at: str | None = None


class Stage5PairUpdate(BaseModel):
    priority: int | None = None
    is_critical: bool | None = None
    significant_attributes: list[str] | None = None
    normative_condition_codes: list[str] | None = None
    merged_function_codes: list[str] | None = None
    notes: str | None = None


class Stage5GenerateOut(BaseModel):
    created: int
    updated: int
    total: int


class ApplicableStatementOut(BaseModel):
    id: int
    code: str
    requirement_code: str = ""
    expression: Any = None
    modes: list[str] = Field(default_factory=list)
    scope_functions: list[str] = Field(default_factory=list)
    scope_phases: list[str] = Field(default_factory=list)
    boundary_class: str = ""
    statement_kind: str = ""
    implicit_thresholds: list[Any] = Field(default_factory=list)


class NormativeThresholdIn(BaseModel):
    statement_code: str | None = None
    parameter_code: str | None = None
    operator: str | None = None
    threshold: float | None = None
    recalc: str | None = None
    explanation: str | None = None
    implicit_threshold: dict[str, Any] | None = None


class NormativeCriterionIn(BaseModel):
    thresholds: list[NormativeThresholdIn] = Field(default_factory=list)
    manual_threshold: float | None = None
    unit: str | None = None
    operator: str | None = None
    recalc: str | None = None
    notes: str | None = None


class NormativeCriterionOut(BaseModel):
    assessment: dict[str, Any]
    applicable_statements: list[ApplicableStatementOut] = Field(default_factory=list)


class DynamicCriterionIn(BaseModel):
    model_code: str | None = None
    inputs: dict[str, Any] = Field(default_factory=dict)
    notes: str | None = None


class DynamicCriterionOut(BaseModel):
    assessment: dict[str, Any]
    result: dict[str, Any]


class DynamicComputeOut(BaseModel):
    model_code: str
    result: dict[str, Any]


class TechnicalCriterionIn(BaseModel):
    inputs: dict[str, Any] = Field(default_factory=dict)
    notes: str | None = None


class TechnicalCriterionOut(BaseModel):
    assessment: dict[str, Any]
    result: dict[str, Any]


class RiskCriterionIn(BaseModel):
    inputs: dict[str, Any] = Field(default_factory=dict)
    notes: str | None = None


class RiskCriterionOut(BaseModel):
    assessment: dict[str, Any]
    result: dict[str, Any]


class FinalAttributeIn(BaseModel):
    attribute_code: str
    condition_operator: str = "<="
    rounding_step: float | None = None
    unit: str | None = None
    steps: list[dict[str, Any]] = Field(default_factory=list)
    notes: str | None = None
    theta_oa: float | None = None


class FinalizeIn(BaseModel):
    attributes: list[FinalAttributeIn] = Field(default_factory=list)
    notes: str | None = None


class BoundaryAttributeOut(BaseModel):
    id: int
    pair_id: int
    attribute_code: str
    condition_operator: str
    unit: str | None = None
    theta_norm: float | None = None
    theta_dynamic: float | None = None
    theta_technical: float | None = None
    theta_risk: float | None = None
    theta_final: float | None = None
    theta_oa: float | None = None
    k_star: str | None = None
    rounding_step: float
    sources: list[Any] = Field(default_factory=list)
    oa_condition: dict[str, Any] = Field(default_factory=dict)
    steps: list[Any] = Field(default_factory=list)
    notes: str = ""
    updated_at: str | None = None


class FinalBoundaryOut(BaseModel):
    pair_id: int
    pair_code: str
    attributes: list[BoundaryAttributeOut] = Field(default_factory=list)
    problems: list[str] = Field(default_factory=list)
    complete: bool = False


class BoundaryAttributePatch(BaseModel):
    rounding_step: float | None = None
    notes: str | None = None
    steps: list[dict[str, Any]] | None = None


class Stage5SummaryOut(BaseModel):
    pairs_count: int
    normative_count: int
    dynamic_count: int
    complete_pairs_count: int
    technical_count: int = 0
    risk_count: int = 0
    final_count: int = 0
    complete_final_count: int = 0
    priority_counts: dict[str, int] = Field(default_factory=dict)
    priority_labels: dict[str, str] = Field(default_factory=dict)
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    dynamic_model: str
    dynamic_models: list[dict[str, str]] = Field(default_factory=list)
    dynamic_defaults: dict[str, Any] = Field(default_factory=dict)
    final_checks: list[dict[str, Any]] = Field(default_factory=list)
    final_criteria: list[dict[str, Any]] = Field(default_factory=list)
    ooa_count: int = 0
    boundary_register_count: int = 0
    alignment_count: int = 0
    expert_reviews_count: int = 0
    open_reviews_count: int = 0
    approved: bool = False
    progress: dict[str, Any] = Field(default_factory=dict)
    ooa_defaults: dict[str, Any] = Field(default_factory=dict)
    expert_questions: list[dict[str, str]] = Field(default_factory=list)


class OoaIn(BaseModel):
    event_text: str = ""
    control_config: str = ""
    ksr_calc: str | None = None
    ksr_sec: float | None = None
    mvr_sec: float | None = None
    delta_sec: float | None = None
    transfer_time_sec: float | None = None
    mode: str = ""
    v_lim: float | None = None
    inputs: dict[str, Any] = Field(default_factory=dict)
    notes: str | None = None


class OoaOut(BaseModel):
    id: int | None = None
    pair_id: int
    pair_code: str = ""
    event_text: str = ""
    control_config: str = ""
    ksr_calc: str = ""
    ksr_sec: float | None = None
    mvr_sec: float | None = None
    delta_sec: float | None = None
    transfer_time_sec: float | None = None
    ooa: bool = False
    mode: str = ""
    v_lim: float | None = None
    inputs: dict[str, Any] = Field(default_factory=dict)
    notes: str = ""
    updated_at: str | None = None
    recommended_mode: str = ""
    mvr_plus_delta_sec: float | None = None
    defaults: dict[str, Any] = Field(default_factory=dict)


class BoundaryRegisterIn(BaseModel):
    attribute_code: str | None = None
    condition_operator: str | None = None
    theta_star: float | None = None
    k_star: str | None = None
    boundary_class: str | None = None
    buffer_beta: float | None = None
    theta_pred: float | None = None
    hysteresis_h: float | None = None
    theta_return: float | None = None
    strategy: str | None = None
    control_method: str | None = None
    measure: str | None = None
    observability_ok: bool | None = None
    traceability: dict[str, Any] | None = None
    unit: str | None = None
    notes: str | None = None
    calc_inputs: dict[str, Any] | None = None


class BoundaryRegisterOut(BaseModel):
    id: int
    pair_id: int
    attribute_code: str
    condition_operator: str
    theta_star: float | None = None
    k_star: str | None = None
    boundary_class: str = ""
    buffer_beta: float | None = None
    theta_pred: float | None = None
    hysteresis_h: float | None = None
    theta_return: float | None = None
    strategy: str = ""
    control_method: str = ""
    measure: str = ""
    observability_ok: bool = True
    traceability: dict[str, Any] = Field(default_factory=dict)
    unit: str | None = None
    notes: str = ""
    updated_at: str | None = None
    hysteresis_min: float | None = None
    hysteresis_ok: bool | None = None


class AlignmentIn(BaseModel):
    decision: str | None = None
    conditions: str | None = None
    target_stage: str | None = None
    done: bool | None = None
    notes: str | None = None


class AlignmentOut(BaseModel):
    pair_id: int
    pair_code: str
    fo_mode: str
    boundary_mode: str | None = None
    ooa: bool | None = None
    ksr_sec: float | None = None
    mvr_plus_delta_sec: float | None = None
    has_discrepancy: bool = False
    discrepancy: str = ""
    recommended_decision: str = ""
    recommended_target_stage: str = ""
    decision: str = ""
    conditions: str = ""
    target_stage: str = ""
    done: bool = False
    notes: str = ""
    aligned: bool = False
    saved: bool = False
    updated_at: str | None = None


class Stage5ReviewCreate(BaseModel):
    expert: str = ""
    remark: str = ""
    remark_type: str = "other"
    action: str = ""
    return_step: str = ""
    status: str = "open"


class Stage5ReviewUpdate(BaseModel):
    expert: str | None = None
    remark: str | None = None
    remark_type: str | None = None
    action: str | None = None
    return_step: str | None = None
    status: str | None = None


class Stage5ReviewOut(BaseModel):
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


class Stage5ApproveOut(BaseModel):
    stage: str
    status: str
    version: str | None = None
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None
