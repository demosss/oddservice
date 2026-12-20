from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.classification import ParameterCreate, ParameterOut
from app.schemas.feedback import FeedbackOut


class NormativeGroupIn(BaseModel):
    transport_kind: str = ""
    class_code: str = ""
    vehicle_type: str = ""
    purpose: str = ""
    area: str = ""
    allowed_modes: list[str] = Field(default_factory=list)
    crew_info: str = ""
    control_center_role: str = ""
    cutoff_date: date | None = None
    notes: str = ""


class NormativeGroupOut(BaseModel):
    id: int | None = None
    project_id: int
    transport_kind: str = ""
    class_code: str = ""
    vehicle_type: str = ""
    purpose: str = ""
    area: str = ""
    allowed_modes: list[str] = Field(default_factory=list)
    crew_info: str = ""
    control_center_role: str = ""
    cutoff_date: date | None = None
    notes: str = ""
    updated_at: datetime | None = None


class NormativeDocumentCreate(BaseModel):
    number: int | None = None
    title: str = ""
    hierarchy_level: int = 1
    publisher: str = ""
    edition: str = ""
    effective_date: date | None = None
    for_harmonization: bool = False
    provisions_total: int = 0
    provisions_declarative: int = 0
    inclusion_reason: str = ""
    included: bool = True


class NormativeDocumentUpdate(BaseModel):
    number: int | None = None
    title: str | None = None
    hierarchy_level: int | None = None
    publisher: str | None = None
    edition: str | None = None
    effective_date: date | None = None
    for_harmonization: bool | None = None
    provisions_total: int | None = None
    provisions_declarative: int | None = None
    inclusion_reason: str | None = None
    included: bool | None = None


class NormativeDocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    number: int
    title: str
    hierarchy_level: int
    publisher: str
    edition: str
    effective_date: date | None
    for_harmonization: bool
    provisions_total: int
    provisions_declarative: int
    inclusion_reason: str
    included: bool
    source_file_name: str | None = None
    source_file_type: str | None = None
    source_file_size: int | None = None
    analysis_status: str = "not_started"
    analysis_message: str = ""
    analyzed_at: datetime | None = None
    processing_status: str = "not_started"
    processing_message: str = ""
    created_at: datetime
    updated_at: datetime


class Stage2AnalysisOptionsIn(BaseModel):
    metadata: bool = True
    requirements: bool = True
    double_coding: bool = True
    statements: bool = True
    gaps: bool = True


class DocumentAnalysisRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    document_id: int
    status: str
    options: dict[str, Any]
    current_step: str
    progress_message: str
    result: dict[str, Any]
    error: str
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    updated_at: datetime


class NormativeRequirementCreate(BaseModel):
    code: str | None = None
    document_id: int | None = None
    source_edition: str = ""
    source_point: str = ""
    modality: str = ""
    addressee: str = ""
    action: str = ""
    condition_text: str = ""
    condition_expression: Any = None
    category: str = "Б"
    requirement_type: str = "condition"
    category_d_basis: str | None = None
    processing_result: str = "new"
    function_agent: str | None = None
    org_details: dict[str, Any] | None = None
    candidate_attributes: list[str] = Field(default_factory=list)
    details: dict[str, Any] = Field(default_factory=dict)
    notes: str = ""


class NormativeRequirementUpdate(BaseModel):
    code: str | None = None
    document_id: int | None = None
    source_edition: str | None = None
    source_point: str | None = None
    modality: str | None = None
    addressee: str | None = None
    action: str | None = None
    condition_text: str | None = None
    condition_expression: Any = None
    category: str | None = None
    requirement_type: str | None = None
    category_d_basis: str | None = None
    processing_result: str | None = None
    function_agent: str | None = None
    org_details: dict[str, Any] | None = None
    candidate_attributes: list[str] | None = None
    details: dict[str, Any] | None = None
    notes: str | None = None


class NormativeRequirementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    code: str
    document_id: int | None
    document_title: str | None = None
    source_edition: str
    source_point: str
    modality: str
    addressee: str
    action: str
    condition_text: str
    condition_expression: Any
    category: str
    requirement_type: str
    category_d_basis: str | None
    processing_result: str
    function_agent: str | None = None
    org_details: dict[str, Any] | None = None
    candidate_attributes: list[str]
    details: dict[str, Any]
    notes: str
    created_at: datetime
    updated_at: datetime


class CodingEntryCreate(BaseModel):
    requirement_id: int
    coder1_category: str
    coder2_category: str
    comment: str | None = None


class CodingEntryOut(BaseModel):
    id: int
    project_id: int
    requirement_id: int
    requirement_code: str
    coder1_category: str
    coder2_category: str
    match: bool
    comment: str | None
    created_at: datetime
    updated_at: datetime


class CodingRecommendationOut(BaseModel):
    pair: list[str]
    label: str
    disagreements: int


class CodingMatrixOut(BaseModel):
    labels: list[str]
    counts: list[list[int]]
    row_totals: list[int]
    column_totals: list[int]
    total: int


class CodingSummaryOut(BaseModel):
    sample_size: int
    requirements_total: int
    sample_required: int
    category_counts: dict[str, int]
    category_sample_min: int
    meets_size: bool
    meets_category_min: bool
    meets_sample: bool
    cohen_kappa_min: float
    kappa: float
    observed_agreement: float
    expected_agreement: float
    meets_kappa: bool
    decision_code: str
    decision: str
    recommendations: list[CodingRecommendationOut]
    matrix: CodingMatrixOut


class UncoveredDocumentOut(BaseModel):
    id: int
    number: int
    title: str


class CompletenessOut(BaseModel):
    documents_total: int
    documents_covered: int
    documents_uncovered: list[UncoveredDocumentOut]
    document_coverage: float
    conditions_total: int
    conditions_translated: int
    translation_completeness: float
    completeness_target: float
    complete: bool


class StageCriterionOut(BaseModel):
    code: str
    title: str
    passed: bool
    message: str


class NormativeStatementCreate(BaseModel):
    code: str | None = None
    requirement_id: int | None = None
    expression: Any = None
    modes: list[str] = Field(default_factory=list)
    scope_functions: list[str] = Field(default_factory=list)
    scope_phases: list[str] = Field(default_factory=list)
    boundary_class: str = "жёсткая"
    implicit_thresholds: list[dict[str, Any]] = Field(default_factory=list)
    statement_kind: str = "accepting"
    notes: str = ""


class NormativeStatementUpdate(BaseModel):
    code: str | None = None
    requirement_id: int | None = None
    expression: Any = None
    modes: list[str] | None = None
    scope_functions: list[str] | None = None
    scope_phases: list[str] | None = None
    boundary_class: str | None = None
    implicit_thresholds: list[dict[str, Any]] | None = None
    statement_kind: str | None = None
    notes: str | None = None


class NormativeStatementOut(BaseModel):
    id: int
    project_id: int
    requirement_id: int | None
    requirement_code: str | None = None
    code: str
    expression: Any
    modes: list[str]
    scope_functions: list[str]
    scope_phases: list[str]
    boundary_class: str
    implicit_thresholds: list[dict[str, Any]]
    statement_kind: str
    notes: str
    created_at: datetime
    updated_at: datetime


class NormativeGapCreate(BaseModel):
    code: str | None = None
    requirement_id: int | None = None
    obstacle: str = ""
    assumption: str = ""
    assumption_agreed: bool = False
    impact: str = ""
    decision: str = "replacement"
    proposal: str = ""
    tod_exclusions: list[Any] = Field(default_factory=list)
    status: str = "open"


class NormativeGapUpdate(BaseModel):
    code: str | None = None
    requirement_id: int | None = None
    obstacle: str | None = None
    assumption: str | None = None
    assumption_agreed: bool | None = None
    impact: str | None = None
    decision: str | None = None
    proposal: str | None = None
    tod_exclusions: list[Any] | None = None
    status: str | None = None


class NormativeGapOut(BaseModel):
    id: int
    project_id: int
    requirement_id: int | None
    requirement_code: str | None = None
    code: str
    obstacle: str
    assumption: str
    assumption_agreed: bool
    impact: str
    decision: str
    decision_title: str | None = None
    proposal: str
    tod_exclusions: list[Any]
    status: str
    created_at: datetime
    updated_at: datetime


class StakeholderCreate(BaseModel):
    name: str = ""
    source: str = ""
    power: int = 0
    legitimacy: int = 0
    urgency: int = 0
    required_views: list[str] = Field(default_factory=list)
    questions: str = ""


class StakeholderUpdate(BaseModel):
    name: str | None = None
    source: str | None = None
    power: int | None = None
    legitimacy: int | None = None
    urgency: int | None = None
    required_views: list[str] | None = None
    questions: str | None = None


class StakeholderOut(BaseModel):
    id: int
    project_id: int
    name: str
    source: str
    power: int
    legitimacy: int
    urgency: int
    significance: float
    stakeholder_class: str
    required_views: list[str]
    questions: str
    created_at: datetime
    updated_at: datetime


class Stage2ProgressOut(BaseModel):
    stage: str
    status: str
    version: str | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None


class Stage2SummaryOut(BaseModel):
    progress: Stage2ProgressOut
    metrics: dict[str, Any]
    coding: dict[str, Any]
    statements_count: int
    gaps_count: int
    stakeholders_count: int
    documents_count: int
    requirements_count: int
    requirements_unprocessed: list[dict[str, Any]]
    tod_exclusions_total: int
    criteria: list[StageCriterionOut]
    approved: bool


class Stage2ApproveOut(BaseModel):
    stage: str
    status: str
    version: str | None = None
    criteria: list[StageCriterionOut]
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: datetime | None = None
    updated_at: datetime | None = None


class RequirementAddParameterIn(BaseModel):
    parameter: ParameterCreate
    reason: str = Field(max_length=5000)
    origin_stage: str | None = Field(default=None, max_length=20)
    origin_ref: str | None = Field(default=None, max_length=255)
    feedback_to_stage: str | None = Field(default=None, max_length=20)


class RequirementAddParameterOut(BaseModel):
    parameter: ParameterOut
    feedback: FeedbackOut | None
    classification_status: str
    requirement: NormativeRequirementOut
