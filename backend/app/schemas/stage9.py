from typing import Any

from pydantic import BaseModel, Field


class ScenarioFamilyCreate(BaseModel):
    code: str | None = None
    name: str = ""
    base_situation: str = ""
    competence: str = ""
    modifiers: list[Any] = Field(default_factory=list)
    mode: str = ""
    phase_code: str = ""
    system_state: str = "healthy"
    scenario_count: int = 0
    cell_status: dict[str, Any] = Field(default_factory=dict)
    notes: str = ""


class ScenarioFamilyUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    base_situation: str | None = None
    competence: str | None = None
    modifiers: list[Any] | None = None
    mode: str | None = None
    phase_code: str | None = None
    system_state: str | None = None
    scenario_count: int | None = None
    cell_status: dict[str, Any] | None = None
    notes: str | None = None


class FamilyCellsUpdate(BaseModel):
    cells: dict[str, Any] = Field(default_factory=dict)


class ScenarioFamilyOut(BaseModel):
    id: int
    project_id: int
    code: str
    name: str
    base_situation: str
    competence: str
    modifiers: list[Any] = Field(default_factory=list)
    mode: str
    phase_code: str
    system_state: str
    scenario_count: int
    cell_status: dict[str, Any] = Field(default_factory=dict)
    notes: str = ""
    updated_at: str | None = None


class BoundaryCheckPointCreate(BaseModel):
    family_id: int | None = None
    boundary_ref: str = ""
    boundary_class: str = ""
    theta: float = 0.0
    beta: float = 0.0
    sigma: float = 0.0
    group: str = ""
    attribute_value: float = 0.0
    expected_reaction: str = ""
    dynamic_rate: float | None = None
    runs: int = 100
    result: str | None = None
    notes: str = ""


class BoundaryCheckPointUpdate(BaseModel):
    family_id: int | None = None
    boundary_ref: str | None = None
    boundary_class: str | None = None
    theta: float | None = None
    beta: float | None = None
    sigma: float | None = None
    group: str | None = None
    attribute_value: float | None = None
    expected_reaction: str | None = None
    dynamic_rate: float | None = None
    runs: int | None = None
    result: str | None = None
    notes: str | None = None


class BoundaryPointGenerateIn(BaseModel):
    family_id: int | None = None
    boundary_ref: str = ""
    boundary_class: str = ""
    theta: float
    beta: float = 0.0
    sigma: float = 0.0
    operator: str = ">="
    runs: int | None = None
    expected_reaction: str = ""
    dynamic_rate: float | None = None
    notes: str = ""


class BoundaryCheckPointOut(BaseModel):
    id: int
    project_id: int
    family_id: int | None = None
    boundary_ref: str
    boundary_class: str
    theta: float
    beta: float
    sigma: float
    group: str
    group_label: str = ""
    attribute_value: float
    expected_reaction: str
    dynamic_rate: float | None = None
    runs: int
    result: str | None = None
    result_label: str = ""
    notes: str = ""


class TestPlanItemCreate(BaseModel):
    family_or_point: str = ""
    level: str = ""
    test_environment: str = ""
    models_calibration: str = ""
    tests_count: int = 0
    due_date: str | None = None
    responsible: str = ""
    notes: str = ""


class TestPlanItemUpdate(BaseModel):
    family_or_point: str | None = None
    level: str | None = None
    test_environment: str | None = None
    models_calibration: str | None = None
    tests_count: int | None = None
    due_date: str | None = None
    responsible: str | None = None
    notes: str | None = None


class TestPlanItemOut(BaseModel):
    id: int
    project_id: int
    family_or_point: str
    level: str
    level_label: str = ""
    test_environment: str
    models_calibration: str
    tests_count: int
    due_date: str | None = None
    responsible: str
    notes: str = ""


class TestProtocolCreate(BaseModel):
    scenario: str = ""
    level: str = ""
    zone: str = ""
    success_criterion: str = ""
    result: str = ""
    failure_factor: str = ""
    quality_metrics: dict[str, Any] = Field(default_factory=dict)
    system_version: str = ""
    spec_version: str = ""
    statement_code: str | None = None
    boundary_ref: str | None = None
    notes: str = ""


class TestProtocolUpdate(BaseModel):
    scenario: str | None = None
    level: str | None = None
    zone: str | None = None
    success_criterion: str | None = None
    result: str | None = None
    failure_factor: str | None = None
    quality_metrics: dict[str, Any] | None = None
    system_version: str | None = None
    spec_version: str | None = None
    statement_code: str | None = None
    boundary_ref: str | None = None
    notes: str | None = None


class TestProtocolOut(BaseModel):
    id: int
    project_id: int
    scenario: str
    level: str
    level_label: str = ""
    zone: str
    zone_label: str = ""
    success_criterion: str
    result: str
    result_label: str = ""
    failure_factor: str
    quality_metrics: dict[str, Any] = Field(default_factory=dict)
    system_version: str
    spec_version: str
    statement_code: str | None = None
    boundary_ref: str | None = None
    notes: str = ""
    created_at: str | None = None


class ProtocolStatsOut(BaseModel):
    total: int = 0
    passed: int = 0
    failed: int = 0
    partial: int = 0
    success_rate: float = 0.0
    by_zone: dict[str, Any] = Field(default_factory=dict)
    by_level: dict[str, Any] = Field(default_factory=dict)


class ChangeLogEntryCreate(BaseModel):
    iteration: int = 1
    cause: str = ""
    change_description: str = ""
    scenarios: list[Any] = Field(default_factory=list)
    return_stage: str = ""
    new_version: str = ""
    entry_date: str | None = None
    notes: str = ""


class ChangeLogEntryUpdate(BaseModel):
    iteration: int | None = None
    cause: str | None = None
    change_description: str | None = None
    scenarios: list[Any] | None = None
    return_stage: str | None = None
    new_version: str | None = None
    entry_date: str | None = None
    notes: str | None = None


class ChangeLogEntryOut(BaseModel):
    id: int
    project_id: int
    iteration: int
    cause: str
    cause_label: str = ""
    change_description: str
    scenarios: list[Any] = Field(default_factory=list)
    return_stage: str
    new_version: str
    entry_date: str | None = None
    notes: str = ""


class OperationalDataCheckCreate(BaseModel):
    condition_cell: str = ""
    wc: float = 0.0
    nc: int = 0
    trips_in_data: int = 0
    required_tests: int | None = None
    targeted_plan: str = ""
    notes: str = ""


class OperationalDataCheckUpdate(BaseModel):
    condition_cell: str | None = None
    wc: float | None = None
    nc: int | None = None
    trips_in_data: int | None = None
    required_tests: int | None = None
    targeted_plan: str | None = None
    notes: str | None = None


class OperationalDataCheckOut(BaseModel):
    id: int
    project_id: int
    condition_cell: str
    wc: float
    nc: int
    trips_in_data: int
    nc_ge_nmin: bool
    required_tests: int
    targeted_plan: str
    notes: str = ""
    updated_at: str | None = None


class CoverageAssessmentOut(BaseModel):
    id: int
    project_id: int
    specification_version: str
    cov2: float
    covw: float
    cov_target: float
    cov2_ok: bool = False
    covw_ok: bool = False
    n_required: int
    cl: float
    p_fail: float
    mtbf_required_hours: float | None = None
    observations_total: int
    delta_k: int
    f1: int
    p_unseen: float
    p_unseen_max: float
    converged: bool
    sufficient: bool = False
    computed_at: str | None = None


class CoverageAssessmentCreate(BaseModel):
    specification_version: str = ""
    cov2: float = 0.0
    covw: float = 0.0
    cov_target: float = 0.9
    n_required: int = 0
    cl: float = 0.95
    p_fail: float = 0.001
    mtbf_required_hours: float | None = None
    observations_total: int = 0
    delta_k: int = 0
    f1: int = 0
    p_unseen: float = 0.0
    p_unseen_max: float = 0.001
    converged: bool = False


class CoverageComputeOut(BaseModel):
    assessment: CoverageAssessmentOut
    coverage: dict[str, Any] = Field(default_factory=dict)
    convergence: dict[str, Any] = Field(default_factory=dict)


class ConvergenceOut(BaseModel):
    delta_k: int = 0
    f1: int = 0
    N: int = 0
    p_unseen: float = 0.0
    p_unseen_max: float = 0.001
    converged: bool = False
    unseen_situations: int = 0
    iterations: int = 0
    latest_iteration: int | None = None


class ConvergenceComputeIn(BaseModel):
    N: int | None = None
    delta_k: int | None = None
    f1: int | None = None
    p_unseen_max: float | None = None
    unseen_situations: int | None = None
    iterations: list[dict[str, Any]] | None = None


class Stage9ApproveOut(BaseModel):
    stage: str = "9"
    status: str
    version: str = "1.0.0"
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None


class Stage9SummaryOut(BaseModel):
    criteria: list[dict[str, Any]] = Field(default_factory=list)
    approved: bool = False
    approved_at: str | None = None
    approved_by_id: int | None = None
    version: str | None = None
    families_count: int = 0
    check_points_count: int = 0
    plan_items_count: int = 0
    protocols_count: int = 0
    protocols_passed: int = 0
    protocols_failed: int = 0
    protocols_partial: int = 0
    success_rate: float = 0.0
    change_log_count: int = 0
    operational_checks_count: int = 0
    gaps_count: int = 0
    coverage: dict[str, Any] = Field(default_factory=dict)
    convergence: dict[str, Any] = Field(default_factory=dict)
    coverage_assessment: CoverageAssessmentOut | None = None
    settings: dict[str, Any] = Field(default_factory=dict)
    ml_message: str = ""
    ml_functions_registered: int = 0
