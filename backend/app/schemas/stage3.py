from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class TodIn(BaseModel):
    purpose: str = ""
    transportations: str = ""
    points: str = ""
    schedule: str = ""
    area: str = ""
    season_period: str = ""
    time_of_day: list[Any] = Field(default_factory=list)
    condition_ranges: list[Any] = Field(default_factory=list)
    tod_prime_notes: str = ""
    concept_general: str = ""
    concept_customer: str = ""
    concept_agreed: bool = False
    notes: str = ""


class TodOut(BaseModel):
    id: int | None = None
    project_id: int
    purpose: str = ""
    transportations: str = ""
    points: str = ""
    schedule: str = ""
    area: str = ""
    season_period: str = ""
    time_of_day: list[Any] = Field(default_factory=list)
    condition_ranges: list[Any] = Field(default_factory=list)
    tod_prime_notes: str = ""
    concept_general: str = ""
    concept_customer: str = ""
    concept_agreed: bool = False
    notes: str = ""
    updated_at: datetime | None = None


class OperationStageCreate(BaseModel):
    code: str | None = None
    name: str = ""
    stage_order: int = 0
    functions: list[dict[str, Any]] = Field(default_factory=list)
    notes: str = ""


class OperationStageUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    stage_order: int | None = None
    functions: list[dict[str, Any]] | None = None
    notes: str | None = None


class OperationStageOut(BaseModel):
    id: int
    project_id: int
    code: str
    name: str
    stage_order: int
    functions: list[dict[str, Any]]
    notes: str


class HierarchyNodeCreate(BaseModel):
    code: str | None = None
    level: str = "phase"
    parent_id: int | None = None
    name: str = ""
    interval_start: float | None = None
    interval_end: float | None = None
    interval_unit: str | None = None
    tasks: str = ""
    phase_kind: str = "regular"
    planning_level: str = "operational"
    managed_constraints: str = ""
    unmanaged_constraints: str = ""
    sort_order: int = 0


class HierarchyNodeUpdate(BaseModel):
    code: str | None = None
    level: str | None = None
    parent_id: int | None = None
    name: str | None = None
    interval_start: float | None = None
    interval_end: float | None = None
    interval_unit: str | None = None
    tasks: str | None = None
    phase_kind: str | None = None
    planning_level: str | None = None
    managed_constraints: str | None = None
    unmanaged_constraints: str | None = None
    sort_order: int | None = None


class HierarchyNodeOut(BaseModel):
    id: int
    project_id: int
    code: str
    level: str
    level_label: str
    parent_id: int | None
    name: str
    interval_start: float | None
    interval_end: float | None
    interval_unit: str | None
    tasks: str
    phase_kind: str
    phase_kind_label: str
    planning_level: str
    planning_level_label: str
    managed_constraints: str
    unmanaged_constraints: str
    sort_order: int


class RouteProfileCellCreate(BaseModel):
    cell_number: int
    start_pos: float = 0.0
    end_pos: float = 0.0
    factor: str = "основной"
    attribute_code: str = ""
    reference_value: Any = None
    transfer_coefficient: float | None = None
    design_value: Any = None
    mandatory_point: bool = False
    source: str = ""
    source_date: date | None = None
    interpolation: bool = False


class RouteProfileCellUpdate(BaseModel):
    cell_number: int | None = None
    start_pos: float | None = None
    end_pos: float | None = None
    factor: str | None = None
    attribute_code: str | None = None
    reference_value: Any = None
    transfer_coefficient: float | None = None
    design_value: Any = None
    mandatory_point: bool | None = None
    source: str | None = None
    source_date: date | None = None
    interpolation: bool | None = None


class RouteProfileCellOut(BaseModel):
    id: int
    project_id: int
    cell_number: int
    start_pos: float
    end_pos: float
    factor: str
    attribute_code: str
    reference_value: Any
    transfer_coefficient: float | None
    design_value: Any
    mandatory_point: bool
    source: str
    source_date: date | None
    interpolation: bool


class RouteSectionCreate(BaseModel):
    code: str | None = None
    section_order: int = 0
    first_cell: int = 0
    last_cell: int = 0
    length: float = 0.0
    attributes: dict[str, Any] = Field(default_factory=dict)
    mandatory_boundary_points: bool = False
    design_factor: str = "основной"
    homogeneous: bool = False
    notes: str = ""


class RouteSectionUpdate(BaseModel):
    code: str | None = None
    section_order: int | None = None
    first_cell: int | None = None
    last_cell: int | None = None
    length: float | None = None
    attributes: dict[str, Any] | None = None
    mandatory_boundary_points: bool | None = None
    design_factor: str | None = None
    homogeneous: bool | None = None
    notes: str | None = None


class RouteSectionOut(BaseModel):
    id: int
    project_id: int
    code: str
    section_order: int
    first_cell: int
    last_cell: int
    length: float
    attributes: dict[str, Any]
    mandatory_boundary_points: bool
    design_factor: str
    homogeneous: bool
    notes: str
    updated_at: str | None = None


class SectionHomogeneityOut(BaseModel):
    code: str
    first_cell: int
    last_cell: int
    length: float
    design_factor: str
    mandatory_boundary_points: bool
    attributes: dict[str, Any]
    homogeneous: bool
    reasons: list[str]
    ratios: dict[str, float | None] = Field(default_factory=dict)
    categorical: dict[str, bool] = Field(default_factory=dict)


class SectionCoverageOut(BaseModel):
    factor: str
    cell_numbers: list[int]
    covered_cells: list[int]
    uncovered_cells: list[int]
    overlap_cells: list[int]
    extra_cells: list[int]
    ok: bool


class SectionCheckOut(BaseModel):
    sections: list[SectionHomogeneityOut]
    k: int
    k_max: int
    k_ok: bool
    homogeneous_all: bool
    coverage: list[SectionCoverageOut]
    coverage_ok: bool


class RouteGraphNodeCreate(BaseModel):
    code: str | None = None
    kind: str = "place"
    node_type: str = ""
    name: str = ""
    attributes: dict[str, Any] = Field(default_factory=dict)
    obstacle_basis: str = ""
    source: str = ""
    source_date: date | None = None


class RouteGraphNodeUpdate(BaseModel):
    code: str | None = None
    kind: str | None = None
    node_type: str | None = None
    name: str | None = None
    attributes: dict[str, Any] | None = None
    obstacle_basis: str | None = None
    source: str | None = None
    source_date: date | None = None


class RouteGraphNodeOut(BaseModel):
    id: int
    project_id: int
    code: str
    kind: str
    kind_label: str
    node_type: str
    name: str
    attributes: dict[str, Any]
    obstacle_basis: str
    source: str
    source_date: date | None


class RouteGraphEdgeCreate(BaseModel):
    code: str | None = None
    from_node_id: int | None = None
    to_node_id: int | None = None
    section_id: int | None = None
    edge_type: str = ""
    attributes: dict[str, Any] = Field(default_factory=dict)
    design_factor: str = "основной"
    length: float | None = None


class RouteGraphEdgeUpdate(BaseModel):
    code: str | None = None
    from_node_id: int | None = None
    to_node_id: int | None = None
    section_id: int | None = None
    edge_type: str | None = None
    attributes: dict[str, Any] | None = None
    design_factor: str | None = None
    length: float | None = None


class RouteGraphEdgeOut(BaseModel):
    id: int
    project_id: int
    code: str
    from_node_id: int
    to_node_id: int
    section_id: int | None
    edge_type: str
    attributes: dict[str, Any]
    design_factor: str
    length: float | None


class GroupingComputeIn(BaseModel):
    k: int
    features: list[str] = Field(default_factory=list)
    weights: dict[str, float] | list[float] = Field(default_factory=dict)
    save: bool = False
    selected: bool = False


class GroupingVariantOut(BaseModel):
    k: int
    mean_silhouette: float
    type_mixing: bool
    stability_interval: str


class GroupingComputeOut(BaseModel):
    k: int
    labels: list[int]
    mean_silhouette: float
    type_mixing: bool
    stability_interval: str
    stability_range: list[int] = Field(default_factory=list)
    variants: list[GroupingVariantOut] = Field(default_factory=list)
    details: dict[str, Any] = Field(default_factory=dict)
    saved: dict[str, Any] | None = None


class SectionGroupingCreate(BaseModel):
    k: int
    labels: list[int] = Field(default_factory=list)
    mean_silhouette: float = 0.0
    type_mixing: bool = False
    stability_interval: str = ""
    selected: bool = False
    details: dict[str, Any] = Field(default_factory=dict)


class SectionGroupingUpdate(BaseModel):
    selected: bool | None = None
    stability_interval: str | None = None
    details: dict[str, Any] | None = None


class SectionGroupingOut(BaseModel):
    id: int
    project_id: int
    k: int
    labels: list[Any]
    mean_silhouette: float
    type_mixing: bool
    stability_interval: str
    selected: bool
    details: dict[str, Any]
    created_at: str | None = None


class TripPhaseCreate(BaseModel):
    code: str | None = None
    name: str = ""
    phase_order: int = 0
    is_new_attribute: bool = False
    tasks: str = ""
    allowed_section_types: list[str] = Field(default_factory=list)
    allowed_node_types: list[str] = Field(default_factory=list)
    parameter_ranges: list[dict[str, Any]] = Field(default_factory=list)
    modifiers: list[str] = Field(default_factory=list)
    normative_conditions: list[str] = Field(default_factory=list)
    source_group: str = ""
    notes: str = ""


class TripPhaseUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    phase_order: int | None = None
    is_new_attribute: bool | None = None
    tasks: str | None = None
    allowed_section_types: list[str] | None = None
    allowed_node_types: list[str] | None = None
    parameter_ranges: list[dict[str, Any]] | None = None
    modifiers: list[str] | None = None
    normative_conditions: list[str] | None = None
    source_group: str | None = None
    notes: str | None = None


class PhaseRangeCalculatedOut(BaseModel):
    parameter_code: str
    min: float | None = None
    max: float | None = None
    margin: float | None = None
    unit: str | None = None
    calculated_min: float | None = None
    calculated_max: float | None = None


class TripPhaseOut(BaseModel):
    id: int
    project_id: int
    code: str
    name: str
    phase_order: int
    is_new_attribute: bool
    tasks: str
    allowed_section_types: list[str]
    allowed_node_types: list[str]
    parameter_ranges: list[dict[str, Any]]
    parameter_ranges_calculated: list[PhaseRangeCalculatedOut] = Field(default_factory=list)
    modifiers: list[str]
    normative_conditions: list[str]
    source_group: str
    notes: str
    updated_at: str | None = None


class OperationExposureCreate(BaseModel):
    phase_code: str = ""
    path_share: float = 0.0
    time_share: float = 0.0
    condition_text: str = ""
    repeatability: float = 0.0
    exposure: float | None = None
    joint_series: bool = False
    source_period: str = ""
    uncertainty: str = ""
    notes: str = ""


class OperationExposureUpdate(BaseModel):
    phase_code: str | None = None
    path_share: float | None = None
    time_share: float | None = None
    condition_text: str | None = None
    repeatability: float | None = None
    exposure: float | None = None
    joint_series: bool | None = None
    source_period: str | None = None
    uncertainty: str | None = None
    notes: str | None = None


class OperationExposureOut(BaseModel):
    id: int
    project_id: int
    phase_code: str
    path_share: float
    time_share: float
    condition_text: str
    repeatability: float
    exposure: float
    joint_series: bool
    source_period: str
    uncertainty: str
    notes: str


class ExposureCheckOut(BaseModel):
    records: list[OperationExposureOut]
    count: int
    path_share_sum: float
    time_share_sum: float
    path_ok: bool
    time_ok: bool
    ok: bool
    tolerance: float
    warnings: list[str]


class StageExpertReviewCreate(BaseModel):
    stage: str = "3"
    expert: str = ""
    remark: str = ""
    remark_type: str = "other"
    action: str = ""
    return_step: str = ""
    status: str = "open"


class StageExpertReviewUpdate(BaseModel):
    expert: str | None = None
    remark: str | None = None
    remark_type: str | None = None
    action: str | None = None
    return_step: str | None = None
    status: str | None = None


class StageExpertReviewOut(BaseModel):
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


class CoverageElementOut(BaseModel):
    element_id: int
    element_code: str
    element_kind: str
    kind: str
    type_value: str
    name: str
    phases: list[str]
    phases_count: int
    status: str
    status_label: str
    decision: str
    decision_label: str


class CoverageOut(BaseModel):
    elements: list[CoverageElementOut]
    total: int
    covered: int
    not_covered: int
    ambiguous: int


class Stage3CriterionOut(BaseModel):
    code: str
    title: str
    passed: bool
    message: str


class Stage3ProgressOut(BaseModel):
    stage: str
    status: str
    version: str | None = None
    approved_by_id: int | None = None
    approved_at: str | None = None
    updated_at: str | None = None


class Stage3SummaryOut(BaseModel):
    progress: Stage3ProgressOut
    criteria: list[Stage3CriterionOut]
    approved: bool
    metrics: dict[str, Any]
    priorities: dict[str, Any]
    coverage: CoverageOut
    exposure: ExposureCheckOut


class Stage3ApproveOut(BaseModel):
    stage: str
    status: str
    version: str | None = None
    criteria: list[Stage3CriterionOut]
    snapshot: dict[str, Any] | None = None
    approved_by_id: int | None = None
    approved_at: datetime | None = None
    updated_at: datetime | None = None


class GroupingResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
