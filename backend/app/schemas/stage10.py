from typing import Any

from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Аргумент безопасности (форма 10.1)
# ---------------------------------------------------------------------------


class ArgumentNodeCreate(BaseModel):
    code: str
    node_type: str = "goal"
    statement: str = ""
    level: int = 0
    supported_by: list[str] = Field(default_factory=list)
    in_context_of: list[str] = Field(default_factory=list)
    aggregation: str = "none"
    confidence: float | None = None
    confidence_justification: str = ""
    evidence_class: str | None = None
    evidence_ref: Any = None
    notes: str = ""


class ArgumentNodeUpdate(BaseModel):
    code: str | None = None
    node_type: str | None = None
    statement: str | None = None
    level: int | None = None
    supported_by: list[str] | None = None
    in_context_of: list[str] | None = None
    aggregation: str | None = None
    confidence: float | None = None
    confidence_justification: str | None = None
    evidence_class: str | None = None
    evidence_ref: Any = None
    notes: str | None = None


class ArgumentNodeOut(BaseModel):
    id: int
    project_id: int
    code: str
    node_type: str
    node_type_label: str = ""
    statement: str = ""
    level: int = 0
    supported_by: list[str] = Field(default_factory=list)
    in_context_of: list[str] = Field(default_factory=list)
    aggregation: str = "none"
    aggregation_label: str = ""
    confidence: float | None = None
    confidence_justification: str = ""
    evidence_class: str | None = None
    evidence_class_label: str = ""
    evidence_ref: Any = None
    notes: str = ""
    updated_at: str | None = None


class ArgumentChecksOut(BaseModel):
    passed: bool
    violations: list[dict[str, Any]] = Field(default_factory=list)


class ArgumentConfidenceOut(BaseModel):
    confidences: dict[str, float] = Field(default_factory=dict)
    c_G0: float = 0.0
    c_target: float = 0.8
    meets_target: bool = False


class ArgumentSensitivityOut(BaseModel):
    base_c_G0: float = 0.0
    c_target: float = 0.8
    base_meets_target: bool = False
    uniform_decreases: list[dict[str, Any]] = Field(default_factory=list)
    classes: list[dict[str, Any]] = Field(default_factory=list)
    most_influential: list[str] = Field(default_factory=list)
    max_uniform_decrease: float = 0.0
    confidences: dict[str, float] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Свидетельства (форма 10.2)
# ---------------------------------------------------------------------------


class EvidenceItemCreate(BaseModel):
    code: str | None = None
    title: str = ""
    evidence_class: str = "E1"
    source_stage: str = ""
    source_form: str = ""
    source_ref: Any = None
    confidence: float = 0.0
    confidence_justification: str = ""
    depends_on: list[str] = Field(default_factory=list)
    notes: str = ""


class EvidenceItemUpdate(BaseModel):
    code: str | None = None
    title: str | None = None
    evidence_class: str | None = None
    source_stage: str | None = None
    source_form: str | None = None
    source_ref: Any = None
    confidence: float | None = None
    confidence_justification: str | None = None
    depends_on: list[str] | None = None
    notes: str | None = None


class EvidenceItemOut(BaseModel):
    id: int
    project_id: int
    code: str
    title: str = ""
    evidence_class: str = "E1"
    evidence_class_label: str = ""
    source_stage: str = ""
    source_form: str = ""
    source_ref: Any = None
    confidence: float = 0.0
    confidence_justification: str = ""
    depends_on: list[str] = Field(default_factory=list)
    notes: str = ""


class EvidenceMatrixRow(BaseModel):
    goal_code: str | None = None
    goal_statement: str = ""
    evidence_code: str = ""
    title: str = ""
    evidence_class: str = ""
    evidence_class_label: str = ""
    source_stage: str = ""
    source_form: str = ""
    confidence: float | None = None
    confidence_justification: str = ""
    depends_on: list[str] = Field(default_factory=list)


class EvidenceMatrixOut(BaseModel):
    rows: list[EvidenceMatrixRow] = Field(default_factory=list)
    evidence_count: int = 0
    goals_without_evidence: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Трассировка (шаг 10.3)
# ---------------------------------------------------------------------------


class TraceabilityStatementOut(BaseModel):
    statement_id: int
    code: str
    function_code: str
    phase_code: str
    kind: str
    mode: str | None = None
    parameter_codes: list[str] = Field(default_factory=list)
    complete: bool
    links: dict[str, bool] = Field(default_factory=dict)


class TraceabilityOut(BaseModel):
    tau_tr: float
    total: int
    complete: int
    specification_id: int | None = None
    specification_version: str | None = None
    statements: list[TraceabilityStatementOut] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# МО и эквивалентный уровень (форма 10.4)
# ---------------------------------------------------------------------------


class GapJustificationCreate(BaseModel):
    gap_id: int | None = None
    ml_function_code: str | None = None
    decision: str = ""
    criterion: str = ""
    evidence_ref: Any = None
    argument_node_code: str = ""
    regulator_agreed: bool = False
    notes: str = ""


class GapJustificationUpdate(BaseModel):
    gap_id: int | None = None
    ml_function_code: str | None = None
    decision: str | None = None
    criterion: str | None = None
    evidence_ref: Any = None
    argument_node_code: str | None = None
    regulator_agreed: bool | None = None
    notes: str | None = None


class GapJustificationOut(BaseModel):
    id: int
    project_id: int
    gap_id: int | None = None
    ml_function_code: str | None = None
    decision: str = ""
    decision_label: str = ""
    criterion: str = ""
    evidence_ref: Any = None
    argument_node_code: str = ""
    regulator_agreed: bool = False
    notes: str = ""
    updated_at: str | None = None


# ---------------------------------------------------------------------------
# Комплект документов (форма 10.5)
# ---------------------------------------------------------------------------


class SafetyCaseDocumentCreate(BaseModel):
    number: int
    title: str = ""
    responsible_role: str = ""
    source_stage: str = ""
    version: str = ""
    doc_date: str | None = None
    notes: str = ""


class SafetyCaseDocumentUpdate(BaseModel):
    number: int | None = None
    title: str | None = None
    responsible_role: str | None = None
    source_stage: str | None = None
    version: str | None = None
    doc_date: str | None = None
    notes: str | None = None


class SafetyCaseDocumentOut(BaseModel):
    id: int
    project_id: int
    number: int
    title: str = ""
    responsible_role: str = ""
    source_stage: str = ""
    version: str = ""
    doc_date: str | None = None
    notes: str = ""


# ---------------------------------------------------------------------------
# Повторное одобрение по вложенности (форма 10.6)
# ---------------------------------------------------------------------------


class NestingCheckCreate(BaseModel):
    element_type: str = "section"
    element_code: str = ""
    key_attributes: dict[str, Any] = Field(default_factory=dict)
    approved_parameters: dict[str, Any] = Field(default_factory=dict)
    notes: str = ""


class NestingCheckUpdate(BaseModel):
    element_type: str | None = None
    element_code: str | None = None
    key_attributes: dict[str, Any] | None = None
    approved_parameters: dict[str, Any] | None = None
    notes: str | None = None


class NestingCheckOut(BaseModel):
    id: int
    project_id: int
    element_type: str
    element_type_label: str = ""
    element_code: str
    key_attributes: dict[str, Any] = Field(default_factory=dict)
    approved_parameters: dict[str, Any] = Field(default_factory=dict)
    nested: bool = False
    reason: str = ""
    repeated_stages: list[str] = Field(default_factory=list)
    notes: str = ""


class NestingEvaluateIn(BaseModel):
    element_type: str = "section"
    element_code: str = ""
    key_attributes: dict[str, Any] = Field(default_factory=dict)
    approved_parameters: dict[str, Any] = Field(default_factory=dict)


class NestingEvaluateOut(BaseModel):
    nested: bool
    manual: bool
    reason: str = ""
    repeated_stages: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Надзор и статистический контроль (форма 10.7)
# ---------------------------------------------------------------------------


class SupervisionActionCreate(BaseModel):
    action: str = ""
    roles: dict[str, str] = Field(default_factory=dict)
    notes: str = ""


class SupervisionActionUpdate(BaseModel):
    action: str | None = None
    roles: dict[str, str] | None = None
    notes: str | None = None


class SupervisionActionOut(BaseModel):
    id: int
    project_id: int
    action: str = ""
    roles: dict[str, str] = Field(default_factory=dict)
    notes: str = ""
    valid: bool = False


class StatControlCreate(BaseModel):
    specification_version: str = ""
    period_label: str = ""
    lambda0: float = 0.0
    t_period: float = 1.0
    x_actual: float = 0.0
    k_value: float | None = None
    h_value: float | None = None
    notes: str = ""


class StatControlUpdate(BaseModel):
    specification_version: str | None = None
    period_label: str | None = None
    lambda0: float | None = None
    t_period: float | None = None
    x_actual: float | None = None
    k_value: float | None = None
    h_value: float | None = None
    notes: str | None = None


class StatControlOut(BaseModel):
    id: int
    project_id: int
    specification_version: str = ""
    period_label: str = ""
    lambda0: float = 0.0
    t_period: float = 1.0
    x_actual: float = 0.0
    expected: float = 0.0
    ucl: float = 0.0
    cusum_c: float = 0.0
    k_value: float = 0.0
    h_value: float = 0.0
    signal: bool = False
    notes: str = ""


class StatControlComputeIn(BaseModel):
    lambda0: float
    t_period: float = 1.0
    x_actual: float = 0.0
    k_value: float | None = None
    h_value: float | None = None
    previous_c: float = 0.0


class StatControlComputeOut(BaseModel):
    expected: float
    ucl: float
    cusum_c: float
    k_value: float
    h_value: float
    signal: bool


# ---------------------------------------------------------------------------
# Управление изменениями (форма 10.8)
# ---------------------------------------------------------------------------


class ChangeRecordCreate(BaseModel):
    number: int | None = None
    initiator: str = ""
    changed_elements: str = ""
    impact_down: str = ""
    impact_up: str = ""
    change_class: str = "minor"
    repeated_stages: list[str] = Field(default_factory=list)
    repeated_scenarios: list[str] = Field(default_factory=list)
    version: str = ""
    regulator_decision: str = ""
    notes: str = ""


class ChangeRecordUpdate(BaseModel):
    number: int | None = None
    initiator: str | None = None
    changed_elements: str | None = None
    impact_down: str | None = None
    impact_up: str | None = None
    change_class: str | None = None
    repeated_stages: list[str] | None = None
    repeated_scenarios: list[str] | None = None
    version: str | None = None
    regulator_decision: str | None = None
    notes: str | None = None


class ChangeRecordOut(BaseModel):
    id: int
    project_id: int
    number: int
    initiator: str = ""
    changed_elements: str = ""
    impact_down: str = ""
    impact_up: str = ""
    change_class: str = "minor"
    change_class_label: str = ""
    repeated_stages: list[str] = Field(default_factory=list)
    repeated_scenarios: list[str] = Field(default_factory=list)
    version: str = ""
    regulator_decision: str = ""
    notes: str = ""
    created_at: str | None = None


# ---------------------------------------------------------------------------
# Рецензирование (форма 10.9)
# ---------------------------------------------------------------------------


class ReviewCreate(BaseModel):
    expert: str = ""
    remark: str
    remark_type: str = ""
    action: str = ""
    return_step: str = ""
    context: str | None = None
    status: str = "open"


class ReviewUpdate(BaseModel):
    expert: str | None = None
    remark: str | None = None
    remark_type: str | None = None
    action: str | None = None
    return_step: str | None = None
    context: str | None = None
    status: str | None = None


class ReviewOut(BaseModel):
    id: int
    project_id: int
    stage: str
    expert: str = ""
    remark: str = ""
    remark_type: str = ""
    action: str = ""
    return_step: str = ""
    context: str | None = None
    status: str = "open"
    created_at: str | None = None
    closed_at: str | None = None


# ---------------------------------------------------------------------------
# Сводка и утверждение
# ---------------------------------------------------------------------------


class Stage10SummaryOut(BaseModel):
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    approved: bool = False
    approved_at: str | None = None
    approved_by_id: int | None = None
    version: str | None = None
    approved_spec_version: str | None = None
    c_target: float = 0.8
    argument: dict[str, Any] = Field(default_factory=dict)
    traceability: dict[str, Any] = Field(default_factory=dict)
    counts: dict[str, int] = Field(default_factory=dict)
    specification: dict[str, Any] = Field(default_factory=dict)


class Stage10ApproveIn(BaseModel):
    approved_spec_version: str | None = None


class Stage10ApproveOut(BaseModel):
    stage: str
    status: str
    version: str
    approved_spec_version: str | None = None
    approved_spec_status: str | None = None
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None
