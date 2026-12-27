export type GlobalRole = 'admin' | 'user'
export type ProjectRole = 'owner' | 'manager' | 'analyst' | 'expert' | 'reviewer' | 'viewer'

export interface User {
  id: number
  email: string
  full_name: string
  global_role: GlobalRole
  is_active: boolean
  created_at: string
}

export interface TransportProfileConfig {
  terms?: Record<string, string>
  layers?: { code: string; name: string }[]
  classification_template?: {
    layer_code?: string
    code: string
    name: string
    data_type: string
    unit?: string | null
    value_domain?: Record<string, unknown>
    assignment_method?: string
  }[]
  phase_templates?: string[]
  function_templates?: string[]
  fallback_templates?: { code: string; name: string; level: string }[]
  agent_templates?: { code: string; name: string }[]
  node_templates?: string[]
  section_templates?: string[]
  situation_templates?: string[]
  modifier_templates?: string[]
  normative_hierarchy?: { level: number; name: string }[]
  defaults?: Record<string, unknown>
}

export interface TransportProfileTemplate {
  code: string
  name: string
  description: string
}

export interface TransportProfile {
  id: number
  code: string
  name: string
  description: string
  is_builtin: boolean
  config: TransportProfileConfig
}

export interface Member {
  id: number
  user_id: number
  email: string
  full_name: string
  role: ProjectRole
}

export interface Project {
  id: number
  name: string
  description: string
  transport_profile_id: number
  transport_profile_code: string
  transport_profile_name: string
  owner_id: number
  role: ProjectRole
  status: string
  created_at: string
  updated_at: string
}

export interface ProjectDetail extends Project {
  terminology_overrides: Record<string, string>
  settings: Record<string, unknown>
  members: Member[]
}

export interface ProjectTermsResponse {
  terms: Record<string, string>
}

export interface ProjectSettingsResponse {
  defaults: Record<string, unknown>
  effective: Record<string, unknown>
}

export type ClassificationStatus = 'draft' | 'published' | 'archived'
export type ParameterLevel = 0 | 1 | 2
export type ParameterDataType = 'bool' | 'cat' | 'ord' | 'num' | 'layer'
export type AssignmentMethod = 'restrictive' | 'permissive'

export interface Classification {
  id: number
  project_id: number
  name: string
  transport_profile_id: number
  transport_profile_code: string
  transport_profile_name: string
  version: string
  status: ClassificationStatus
  extension_rule?: string | null
  parameters_count: number
  published_at: string | null
  created_at: string
  updated_at: string
  parent_classification_id: number | null
}

export interface ValueDomain {
  min?: number
  max?: number
  step?: number
  include_min?: boolean
  include_max?: boolean
  options?: string[]
  bins?: { code: string; min: number; max: number; include_min?: boolean; include_max?: boolean }[]
  [key: string]: unknown
}

export interface Parameter {
  id: number
  classification_id: number
  code: string
  layer_code: string
  level: ParameterLevel
  parent_id: number | null
  name: string
  transport_scope: string[]
  data_type: ParameterDataType
  unit: string | null
  value_domain: ValueDomain
  use_in_situations?: boolean
  dataset_granularity?: 'scene' | 'frame' | 'object'
  assignment_method: AssignmentMethod
  typical_functions: string | null
  definition: string | null
  is_calculated: boolean
  calc_formula: string | null
  calc_inputs: string[]
  empirical_source: string | null
  relative_error: number | null
  influence_functions: string | null
  measurement: Record<string, unknown>
  origin_stage: string | null
  origin_ref: string | null
  is_significant: boolean
  significance_score: number | null
  created_at: string
  updated_at: string
}

export interface ClassificationDetail extends Classification {
  parameters: Parameter[]
  pending_changes: boolean
}

export interface ClassificationVersion {
  id: number
  version: string
  created_at: string
  change_note: string
  basis: string
  change_reason: string
  approved_by_name: string | null
  parameters_count: number
  is_current: boolean
}

export interface PublishResponse {
  version: string
  status: ClassificationStatus
  published_at: string | null
  change_kind: string
}

export interface VersionSnapshotResponse {
  version: string
  snapshot: Record<string, unknown>
}

export type OriginStage =
  | '1'
  | '2'
  | '3'
  | '4'
  | '5.normative'
  | '5.dynamic'
  | '5.technical'
  | '5.risk'
  | '9'
  | '10'
  | 'manual'

export interface StageFeedback {
  id: number
  project_id: number
  from_stage: string
  to_stage: string
  reason: string
  entity_type: string | null
  entity_id: string | null
  status: 'open' | 'closed'
  created_by_id: number
  created_by_name: string | null
  created_at: string
  resolved_at: string | null
  resolved_by_id: number | null
  resolved_by_name: string | null
}

export interface ClassificationDiffChanged {
  code: string
  name: string
  fields: Record<string, { from: unknown; to: unknown }>
}

export interface ClassificationDiff {
  from_version: string
  to_version: string
  added: Record<string, unknown>[]
  removed: Record<string, unknown>[]
  changed: ClassificationDiffChanged[]
  change_kind: string
}

export interface EnrichResponse {
  parameter: Parameter
  feedback: StageFeedback | null
  classification_status: ClassificationStatus
}

export interface StageCriterion {
  code: string
  title: string
  passed: boolean
  message: string
}

export type StageProgressStatus = 'draft' | 'in_progress' | 'approved'

export interface StageProgress {
  stage: string
  status: StageProgressStatus
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

export interface Stage1Kappa {
  checklists: number
  checklists_min: number
  items: number
  total: number
  accepted: number
  kappa: number
  complete: boolean
}

export interface Stage1Overview {
  classification_missing: boolean
  classification_id: number | null
  classification_version: string | null
  classification_status: ClassificationStatus | null
  extension_rule: string | null
  progress: StageProgress
  criteria: StageCriterion[]
  kappa: Stage1Kappa
  checklists_count: number
  hazardous_count: number
  rounds: ExpertRound[]
}

export type ChecklistAnswer = 'covered' | 'not_applicable'

export interface ChecklistItem {
  id: number
  checklist_id: number
  number: number
  text: string
  answer: ChecklistAnswer | null
  parameter_code: string | null
  justification: string | null
  expert: string | null
  updated_at: string
}

export interface Checklist {
  id: number
  classification_id: number
  project_id: number
  title: string
  source: string
  sort_order: number
  created_at: string
  items: ChecklistItem[]
}

export type HazardOperator = '≥' | '≤' | '=' | '≠' | 'in' | 'not_in'

export interface HazardousTerm {
  parameter_code: string
  operator: HazardOperator
  value: unknown
}

export interface HazardousCondition {
  id: number
  classification_id: number
  number: number
  conditions: HazardousTerm[]
  constraint_text: string
  mechanism: string
  justification: string
  source: string
  created_at: string
  updated_at: string
}

export type ExpertRoundDecision = 'accepted' | 'repeat'

export interface ExpertRound {
  id: number
  classification_id: number
  function_id: number
  round_number: number
  status: 'open' | 'closed'
  m: number
  n: number
  kendall_w: number | null
  chi_square: number | null
  p_value: number | null
  decision: ExpertRoundDecision | null
  closed_at: string | null
  created_by_id: number | null
  created_at: string
}

export interface ExpertScore {
  id: number
  round_id: number
  expert_name: string
  parameter_code: string
  score: number
  comment: string | null
  created_at: string
}

export interface ExpertRoundExpert {
  expert_name: string
  scores: ExpertScore[]
  completed: boolean
}

export interface ExpertRoundParameter {
  code: string
  name: string
  definition: string | null
  data_type: string
  unit: string | null
  [key: string]: unknown
}

export interface ExpertRoundProgress {
  experts_total: number
  experts_completed: number
  experts_min: number
  parameters_total: number
}

export interface ExpertRoundDetail extends ExpertRound {
  parameters: ExpertRoundParameter[]
  experts: ExpertRoundExpert[]
  progress: ExpertRoundProgress
}

export interface FunctionParameter {
  code: string
  name: string
  definition: string | null
  data_type: string
  unit: string | null
  level: number
  applicable: boolean
  mean_score: number | null
  is_significant: boolean
}

export interface ExpertRoundParameterResult {
  code: string
  name: string
  mean_score: number | null
  is_significant: boolean
}

export interface ExpertProtocol {
  form: string
  round: number
  date: string
  m: number
  n: number
  w: number
  chi_square: number
  p_value: number
  decision: ExpertRoundDecision
  decision_label: string
}

export interface ExpertRoundCloseResult {
  kendall_w: number
  chi_square: number
  p_value: number
  decision: ExpertRoundDecision
  m: number
  n: number
  parameters: ExpertRoundParameterResult[]
  protocol: ExpertProtocol
}

export type RequirementCategory = 'А' | 'Б' | 'В' | 'Г'

export type RequirementType = 'condition' | 'function' | 'organization'

export type RequirementProcessingResult =
  | 'new'
  | 'statement_created'
  | 'no_constraint'
  | 'parameter_added'
  | 'function_created'
  | 'organization_created'

export interface NormativeGroup {
  id: number | null
  project_id: number
  transport_kind: string
  class_code: string
  vehicle_type: string
  purpose: string
  area: string
  allowed_modes: string[]
  crew_info: string
  control_center_role: string
  cutoff_date: string | null
  notes: string
  updated_at: string | null
}

export type DocumentAnalysisStatus =
  | 'not_started'
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'

export interface NormativeDocument {
  id: number
  project_id: number
  number: number
  title: string
  hierarchy_level: number
  publisher: string
  edition: string
  effective_date: string | null
  for_harmonization: boolean
  provisions_total: number
  provisions_declarative: number
  inclusion_reason: string
  included: boolean
  source_file_name: string | null
  source_file_type: string | null
  source_file_size: number | null
  analysis_status: DocumentAnalysisStatus
  analysis_message: string
  analyzed_at: string | null
  processing_status: string
  processing_message: string
  created_at: string
  updated_at: string
}

export interface Stage2AnalysisOptions {
  metadata: boolean
  requirements: boolean
  double_coding: boolean
  statements: boolean
  gaps: boolean
}

export interface DocumentAnalysisRun {
  id: number
  project_id: number
  document_id: number
  status: 'pending' | 'running' | 'completed' | 'failed'
  options: Stage2AnalysisOptions
  current_step: string
  progress_message: string
  result: {
    counts?: Record<string, number>
    warnings?: string[]
    progress?: {
      percent: number
      enabled_steps: string[]
      completed_steps: string[]
      current_item: number
      total_items: number
    }
  }
  error: string
  created_at: string
  started_at: string | null
  finished_at: string | null
  updated_at: string
}

export interface LlmStatus {
  configured: boolean
  model: string
  endpoint: string
}

export interface NormativeRequirement {
  id: number
  project_id: number
  code: string
  document_id: number | null
  document_title: string | null
  source_edition: string
  source_point: string
  modality: string
  addressee: string
  action: string
  condition_text: string
  condition_expression: unknown
  category: RequirementCategory
  requirement_type: RequirementType
  category_d_basis: string | null
  processing_result: RequirementProcessingResult
  function_agent: string | null
  org_details: Record<string, string> | null
  candidate_attributes: string[]
  details: Record<string, unknown>
  notes: string
  created_at: string
  updated_at: string
}

export interface CodingEntry {
  id: number
  project_id: number
  requirement_id: number
  requirement_code: string
  coder1_category: RequirementCategory
  coder2_category: RequirementCategory
  match: boolean
  comment: string | null
  created_at: string
  updated_at: string
}

export interface CodingRecommendation {
  pair: string[]
  label: string
  disagreements: number
}

export interface CodingMatrix {
  labels: string[]
  counts: number[][]
  row_totals: number[]
  column_totals: number[]
  total: number
}

export interface CodingSummary {
  sample_size: number
  requirements_total: number
  sample_required: number
  category_counts: Record<string, number>
  category_sample_min: number
  meets_size: boolean
  meets_category_min: boolean
  meets_sample: boolean
  cohen_kappa_min: number
  kappa: number
  observed_agreement: number
  expected_agreement: number
  meets_kappa: boolean
  decision_code: string
  decision: string
  recommendations: CodingRecommendation[]
  matrix: CodingMatrix
}

export interface UncoveredDocument {
  id: number
  number: number
  title: string
}

export interface CompletenessMetrics {
  documents_total: number
  documents_covered: number
  documents_uncovered: UncoveredDocument[]
  document_coverage: number
  conditions_total: number
  conditions_translated: number
  translation_completeness: number
  completeness_target: number
  complete: boolean
}

export type ConditionOperator = '>=' | '<=' | '>' | '<' | '=' | '!=' | 'in' | 'not_in'
export type LogicalOperator = 'and' | 'or'

export type ConditionExpression =
  | {
      type: 'comparison'
      parameter_code: string
      operator: ConditionOperator
      value: unknown
    }
  | { type: 'logical'; op: LogicalOperator; args: ConditionExpression[] }
  | { type: 'not'; arg: ConditionExpression }
  | { type: 'truthy'; parameter_code: string }

export type BoundaryClass = 'жёсткая' | 'оценочная' | 'плановая'
export type StatementKind = 'accepting' | 'rejecting'

export interface ImplicitThreshold {
  name: string
  meaning: string
  stage: string
}

export interface NormativeStatement {
  id: number
  project_id: number
  requirement_id: number | null
  requirement_code: string | null
  code: string
  expression: ConditionExpression
  modes: string[]
  scope_functions: string[]
  scope_phases: string[]
  boundary_class: BoundaryClass
  implicit_thresholds: ImplicitThreshold[]
  statement_kind: StatementKind
  notes: string
  created_at: string
  updated_at: string
}

export type GapDecision = 'replacement' | 'mode_restriction' | 'exclusion_from_tod' | 'assumption'
export type GapStatus = 'open' | 'closed'

export interface NormativeGap {
  id: number
  project_id: number
  requirement_id: number | null
  requirement_code: string | null
  code: string
  obstacle: string
  assumption: string
  assumption_agreed: boolean
  impact: string
  decision: GapDecision
  decision_title: string | null
  proposal: string
  tod_exclusions: unknown[]
  status: GapStatus
  created_at: string
  updated_at: string
}

export type StakeholderClass = 'key' | 'significant' | 'background'

export interface Stakeholder {
  id: number
  project_id: number
  name: string
  source: string
  power: number
  legitimacy: number
  urgency: number
  significance: number
  stakeholder_class: StakeholderClass
  required_views: string[]
  questions: string
  created_at: string
  updated_at: string
}

export interface Stage2Progress {
  stage: string
  status: StageProgressStatus
  version: string | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

export interface Stage2CodingSummary {
  kappa: number
  cohen_kappa_min: number
  meets_kappa: boolean
  sample_size: number
  sample_required: number
  meets_sample: boolean
  decision: string
}

export interface Stage2Summary {
  progress: Stage2Progress
  metrics: CompletenessMetrics
  coding: Stage2CodingSummary
  statements_count: number
  gaps_count: number
  stakeholders_count: number
  documents_count: number
  requirements_count: number
  requirements_unprocessed: NormativeRequirement[]
  tod_exclusions_total: number
  criteria: StageCriterion[]
  approved: boolean
}

export interface Stage2ApproveResult {
  stage: string
  status: string
  version: string | null
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

export type HierarchyLevel = 'stage' | 'trip_stage' | 'phase'
export type PhaseKind = 'regular' | 'auxiliary' | 'emergency'
export type PlanningLevel = 'strategic' | 'tactical' | 'operational'
export type IntervalUnit = 'time' | 'distance'
export type NodeKind = 'place' | 'obstacle' | 'waypoint'
export type CoverageStatus = 'covered' | 'not_covered' | 'ambiguous'
export type ReviewStatus = 'open' | 'closed'
export type ReviewType =
  | 'missed_condition'
  | 'missed_situation'
  | 'mixed_tasks'
  | 'minor_difference'
  | 'other'

export interface TodConditionRange {
  text?: string
  element?: string
  value?: string
  transport_kind?: string
  source?: string
  stage2_constraint?: string
  note?: string
  [key: string]: unknown
}

export interface TodDescription {
  id: number | null
  project_id: number
  purpose: string
  transportations: string
  points: string
  schedule: string
  area: string
  season_period: string
  time_of_day: string[]
  condition_ranges: (string | TodConditionRange)[]
  tod_prime_notes: string
  concept_general: string
  concept_customer: string
  concept_agreed: boolean
  notes: string
  updated_at: string | null
}

export interface StageFunction {
  function: string
  agent: string
  oe_required: boolean
  feature: string
}

export interface OperationStage {
  id: number
  project_id: number
  code: string
  name: string
  stage_order: number
  functions: StageFunction[]
  notes: string
}

export interface PhaseHierarchyNode {
  id: number
  project_id: number
  code: string
  level: HierarchyLevel
  level_label: string
  parent_id: number | null
  name: string
  interval_start: number | null
  interval_end: number | null
  interval_unit: IntervalUnit | null
  tasks: string
  phase_kind: PhaseKind
  phase_kind_label: string
  planning_level: PlanningLevel
  planning_level_label: string
  managed_constraints: string
  unmanaged_constraints: string
  sort_order: number
}

export interface RouteProfileCell {
  id: number
  project_id: number
  cell_number: number
  start_pos: number
  end_pos: number
  factor: string
  attribute_code: string
  reference_value: unknown
  transfer_coefficient: number | null
  design_value: unknown
  mandatory_point: boolean
  source: string
  source_date: string | null
  interpolation: boolean
}

export interface RouteSection {
  id: number
  project_id: number
  code: string
  section_order: number
  first_cell: number
  last_cell: number
  length: number
  attributes: Record<string, unknown>
  mandatory_boundary_points: boolean
  design_factor: string
  homogeneous: boolean
  notes: string
  updated_at: string | null
}

export interface SectionAttributeResult {
  categorical?: boolean
  min?: number
  max?: number
  range?: number
  tolerance?: number
  ratio?: number
  categorical_constant?: boolean
  value?: unknown
  ok?: boolean
}

export interface SectionHomogeneity {
  code: string
  first_cell: number
  last_cell: number
  length: number
  design_factor: string
  mandatory_boundary_points: boolean
  attributes: Record<string, SectionAttributeResult>
  homogeneous: boolean
  reasons: string[]
  ratios: Record<string, number | null>
  categorical: Record<string, boolean>
}

export interface SectionCoverage {
  factor: string
  cell_numbers: number[]
  covered_cells: number[]
  uncovered_cells: number[]
  overlap_cells: number[]
  extra_cells: number[]
  ok: boolean
}

export interface SectionCheckResult {
  sections: SectionHomogeneity[]
  k: number
  k_max: number
  k_ok: boolean
  homogeneous_all: boolean
  coverage: SectionCoverage[]
  coverage_ok: boolean
}

export interface RouteGraphNode {
  id: number
  project_id: number
  code: string
  kind: NodeKind
  kind_label: string
  node_type: string
  name: string
  attributes: Record<string, unknown>
  obstacle_basis: string
  source: string
  source_date: string | null
}

export interface RouteGraphEdge {
  id: number
  project_id: number
  code: string
  from_node_id: number
  to_node_id: number
  section_id: number | null
  edge_type: string
  attributes: Record<string, unknown>
  design_factor: string
  length: number | null
}

export interface SectionGrouping {
  id: number
  project_id: number
  k: number
  labels: number[]
  mean_silhouette: number
  type_mixing: boolean
  stability_interval: string
  selected: boolean
  details: Record<string, unknown> & {
    objects?: {
      index: number
      code: string
      type: string
      cluster: number
      silhouette: number
    }[]
  }
  created_at: string | null
}

export interface GroupingVariant {
  k: number
  mean_silhouette: number
  type_mixing: boolean
  stability_interval: string
}

export interface GroupingComputeResult {
  k: number
  labels: number[]
  mean_silhouette: number
  type_mixing: boolean
  stability_interval: string
  stability_range: number[]
  variants: GroupingVariant[]
  details: Record<string, unknown> & {
    objects?: {
      index: number
      code: string
      type: string
      cluster: number
      silhouette: number
    }[]
  }
  saved: SectionGrouping | null
}

export interface PhaseParameterRange {
  parameter_code: string
  min: number | null
  max: number | null
  unit?: string | null
}

export interface PhaseRangeCalculated {
  parameter_code: string
  min: number | null
  max: number | null
  margin: number | null
  unit: string | null
  calculated_min: number | null
  calculated_max: number | null
}

export interface TripPhase {
  id: number
  project_id: number
  code: string
  name: string
  phase_order: number
  is_new_attribute: boolean
  tasks: string
  allowed_section_types: string[]
  allowed_node_types: string[]
  parameter_ranges: PhaseParameterRange[]
  parameter_ranges_calculated: PhaseRangeCalculated[]
  modifiers: string[]
  normative_conditions: string[]
  source_group: string
  notes: string
  updated_at: string | null
}

export interface OperationExposure {
  id: number
  project_id: number
  phase_code: string
  path_share: number
  time_share: number
  condition_text: string
  repeatability: number
  exposure: number
  joint_series: boolean
  source_period: string
  uncertainty: string
  notes: string
}

export interface ExposureCheck {
  records: OperationExposure[]
  count: number
  path_share_sum: number
  time_share_sum: number
  path_ok: boolean
  time_ok: boolean
  ok: boolean
  tolerance: number
  warnings: string[]
}

export interface StageExpertReview {
  id: number
  project_id: number
  stage: string
  expert: string
  remark: string
  remark_type: ReviewType
  remark_type_label: string
  action: string
  return_step: string
  status: ReviewStatus
  status_label: string
  created_at: string | null
  closed_at: string | null
}

export interface CoverageElement {
  element_id: number
  element_code: string
  element_kind: 'node' | 'edge'
  kind: string
  type_value: string
  name: string
  phases: string[]
  phases_count: number
  status: CoverageStatus
  status_label: string
  decision: string
  decision_label: string
}

export interface CoverageResult {
  elements: CoverageElement[]
  total: number
  covered: number
  not_covered: number
  ambiguous: number
}

export interface Stage3Summary {
  progress: StageProgress & { version: string | null }
  criteria: StageCriterion[]
  approved: boolean
  metrics: {
    factors: string[]
    profile_cells_count: number
    sections_count: number
    homogeneous_sections_count: number
    k_max: number
    l_min: number | null
    delta_s: number | null
    grouping_omega: number | null
    stages_count: number
    hierarchy_count: number
    nodes_count: number
    edges_count: number
    phases_count: number
    reviews_count: number
    open_reviews_count: number
    experts_count: number
    experts_min: number
    exposure_count: number
    selected_grouping: SectionGrouping | null
  }
  priorities: {
    stage2_tod_exclusions: string[]
  }
  coverage: CoverageResult
  exposure: ExposureCheck
}

export interface Stage3ApproveResult {
  stage: string
  status: string
  version: string | null
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}


export type ExecutorValue = 'Ч' | 'Совм.' | 'А'
export type Stage4Agent = 'A' | 'R' | 'L' | 'E'
export type Stage4FunctionMode = 'ВЫКЛ' | 'НУ' | 'КУ' | 'ОА'
export type Stage4LinkKind = 'control' | 'feedback' | 'organizational'
export type ControlMethod = 'измерение' | 'прогноз' | 'суррогат' | 'запрет'

export interface ImplementationStages {
  obtain: ExecutorValue
  analyze: ExecutorValue
  decide: ExecutorValue
  execute: ExecutorValue
}

export interface Stage4Function {
  id: number
  project_id: number
  code: string
  name: string
  tasks: string
  norm_requirement_code: string | null
  is_critical: boolean
  phase_codes: string[]
  implementation_stages: ImplementationStages
  supervision: string
  mode: Stage4FunctionMode
  depends_on: string[]
  typical_function: string
  notes: string
  sort_order: number
  created_at?: string | null
  updated_at?: string | null
}

export interface SystemElement {
  id: number
  project_id: number
  code: string
  name: string
  kind: string
  is_external: boolean
  power_source: string
  comm_channel: string
  notes: string
}

export interface PathSet {
  id: number
  project_id: number
  function_code: string
  agent: Stage4Agent
  agent_label: string
  set_number: number
  elements: string[]
  common_element: string
  redundancy: number
  stability_method: string
  designer_requirement: string
  notes: string
}

export interface PathSetViolation {
  function_code: string
  function_name: string
  kind: string
  message: string
  redundancy?: number | null
}

export interface PathSetCheckResult {
  critical_count: number
  violations: PathSetViolation[]
  ok: boolean
}

export interface ControlLink {
  id: number
  project_id: number
  number: number
  kind: Stage4LinkKind
  kind_label: string
  from_agent: string
  to_agent: string
  content: string
  channel: string
  l95_sec: number | null
  bandwidth_mbps: number | null
  availability_eta: number | null
}

export interface ChannelAdmissibility {
  id: number
  project_id: number
  phase_code: string
  channel: string
  l95_sec: number | null
  bandwidth_mbps: number | null
  availability_eta: number | null
  nu_from_center_allowed: boolean
  ku_with_center_supervision_allowed: boolean
  backup_channel: string
  notes: string
}

export interface MeasurementSources {
  main: string
  backup: string[]
}

export interface MeasurementData {
  sources?: MeasurementSources
  accuracy_operating?: string | null
  update_rate_hz?: number | null
  latency_sec?: number | null
  receiver?: string | null
  forecast_horizon_sec?: number | null
  surrogate?: string | null
  control_by_phase?: Record<string, ControlMethod>
  expansion_measure?: string | null
  [key: string]: unknown
}

export interface MeasurementItem {
  id: number
  code: string
  name: string
  layer_code: string
  is_significant: boolean
  measurement: MeasurementData
  missing: string[]
  missing_labels: string[]
  complete: boolean
}

export interface MeasurementGap {
  parameter_id: number
  parameter_code: string
  parameter_name: string
  missing: string[]
  labels: string[]
  message: string
}

export interface Stage4Summary {
  progress: StageProgress & { version: string | null }
  criteria: StageCriterion[]
  approved: boolean
  path_set_check: PathSetCheckResult
  measurement_gaps: MeasurementGap[]
  thresholds: {
    l_max_nu_sec: number
    l_max_ku_sec: number
    b_min_mbps: number
    eta_min: number
  }
  fo_violations: FoCell[]
  workload: WorkloadSummary
  metrics: {
    functions_count: number
    critical_functions_count: number
    elements_count: number
    path_sets_count: number
    control_links_count: number
    channel_admissibility_count: number
    phases_count: number
    parameters_count: number
    significant_parameters_count: number
    measurement_complete_count: number
    fo_cells_count?: number
    fo_violations_count?: number
    workload_phases_count?: number
    external_systems_count?: number
    operation_modes_count?: number
    expert_reviews_count?: number
    open_reviews_count?: number
  }
}

export type FoViolationCode = 'Ф1' | 'Ф2' | 'Ф3' | 'Ф4' | 'Ф5' | 'Ф6' | 'Ф7'
export type DaValue = 'DA0' | 'DA1' | 'DA3'
export type ExternalSystemRole = 'boundary' | 'degradation_event'
export type Stage4ReviewStatus = 'open' | 'closed'
export type Stage4ReviewType =
  | 'completeness'
  | 'realism'
  | 'normative'
  | 'methodology'
  | 'other'

export interface FoCell {
  id: number
  project_id: number
  function_code: string
  phase_code: string
  agent: Stage4Agent | ''
  agent_label: string
  mode: Stage4FunctionMode | ''
  backup_agent: string
  max_norm_mode: Stage4FunctionMode | null
  violation_code: FoViolationCode | null
  violation_label: string | null
  correction: string
  lnrn: string
  da: DaValue | null
  da_label: string | null
  notes: string
  is_stale: boolean
  codes: string[]
  messages: string[]
  updated_at?: string | null
}

export interface FoViolation {
  function_code: string
  phase_code: string
  codes: string[]
  messages: string[]
}

export interface FoValidateResult {
  violations: FoViolation[]
  ok: boolean
}

export interface WorkloadPhase {
  id: number
  project_id: number
  phase_code: string
  t_hours: number
  responsible_post: string
  f6_mode: Stage4FunctionMode
  omega: number | null
  omega_effective: number
  t_omega: number
  tau_hours: number
  notes: string
}

export interface WorkloadRow {
  id?: number
  phase_code: string
  t_hours: number
  responsible_post: string
  f6_mode: Stage4FunctionMode
  omega: number
  omega_explicit?: boolean
  t_omega: number
  tau_hours: number
  notes: string
}

export interface WorkloadSettings {
  p: number
  q: number
  N: number
  T: number
  w_star: number
  p_star: number
  discrete_tasks: number[]
  dispatch_schedule: string
}

export interface WorkloadSummary {
  phases: WorkloadRow[]
  T: number
  sum_t_omega: number
  sum_tau: number
  discrete_tasks: number[]
  W_bar: number
  N: number
  n_w_bar: number
  N_max: number
  P: number
  p: number
  p_star: number
  w_star: number
  q: number
  rho: number
  rho_ok: boolean
  n_w_bar_le_w_star: boolean
  p_le_p_star: boolean
  o8_passed: boolean
  dispatch_allowed: boolean
  dispatch_schedule: string
  o8_satisfied: boolean
  warnings: string[]
  settings: WorkloadSettings
}

export interface ExternalSystem {
  id: number
  project_id: number
  name: string
  functions: string[]
  phases: string[]
  condition_expression: ConditionExpression | null
  pathset_share: number
  role: ExternalSystemRole
  role_label: string
  role_meaning: string
  notes: string
}

export interface OperationModeRequirement {
  id: number
  project_id: number
  phase_code: string
  function_modes: Record<string, Stage4FunctionMode>
  lnrn: string
  l_level: number | null
  r_level: number | null
  responsible_for_vehicle: string
  onboard_requirements: string
  external_requirements: string
  compliance_norm: string
  notes: string
}

export interface Stage4Review {
  id: number
  project_id: number
  stage: string
  expert: string
  remark: string
  remark_type: Stage4ReviewType
  remark_type_label: string
  action: string
  return_step: string
  status: Stage4ReviewStatus
  status_label: string
  created_at?: string | null
  closed_at?: string | null
}

export interface Stage4ApproveResult {
  stage: string
  status: string
  version: string | null
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

export interface Stage5Assessment {
  id: number
  pair_id: number
  criterion: 'normative' | 'dynamic' | 'technical' | 'risk'
  parameter_code: string | null
  threshold_value: number | null
  threshold_text: string | null
  unit: string | null
  operator: string | null
  inputs: {
    thresholds?: Stage5Threshold[]
    manual_threshold?: number | null
    recalc?: string | null
    applicable_statements?: string[]
    model_code?: string
    inputs?: Record<string, unknown>
    [key: string]: unknown
  }
  outputs: Stage5DynamicResult | Record<string, unknown>
  source_ref: string | null
  status: 'draft' | 'done' | 'needs_parameter'
  notes: string
  updated_at: string | null
}

export interface Stage5Threshold {
  statement_code: string | null
  requirement_code: string
  parameter_code: string | null
  operator: string | null
  threshold: number | null
  unit: string | null
  recalc: string | null
  implicit_threshold: { name: string; meaning: string; stage: string } | null
  explanation: string
  input_parameter_code?: string
  input_threshold?: number
}

export interface Stage5Pair {
  id: number
  project_id: number
  code: string
  function_code: string
  function_name: string
  phase_code: string
  phase_name: string
  fo_mode: string
  correction_code: string | null
  is_critical: boolean
  priority: number
  priority_label: string
  significant_attributes: string[]
  normative_condition_codes: string[]
  merged_function_codes: string[]
  notes: string
  sort_order: number
  criteria: {
    normative: Stage5Assessment | null
    dynamic: Stage5Assessment | null
    technical: Stage5Assessment | null
    risk: Stage5Assessment | null
  }
  created_at?: string | null
  updated_at?: string | null
}

export interface Stage5GenerateResult {
  created: number
  updated: number
  total: number
}

export interface Stage5ApplicableStatement {
  id: number
  code: string
  requirement_code: string
  expression: ConditionExpression
  modes: string[]
  scope_functions: string[]
  scope_phases: string[]
  boundary_class: string
  statement_kind: string
  implicit_thresholds: { name: string; meaning: string; stage: string }[]
}

export interface Stage5DynamicCheck {
  code: string
  label: string
  passed: boolean | null
  message: string
  required_width?: number | null
}

export interface Stage5DynamicResult {
  model_code: string
  stopping_distance: number | null
  d_required: number | null
  v_max: number | null
  v_w: number | null
  lane_width: number | null
  beta_drift_deg: number | null
  lane_ok: boolean | null
  v_w_ge_v_control_min: boolean | null
  theta_dyn: number | null
  checks: Stage5DynamicCheck[]
  ok: boolean
  inputs: Record<string, unknown>
}

export interface Stage5NormativeCriterionResult {
  assessment: Stage5Assessment
  applicable_statements: Stage5ApplicableStatement[]
}

export interface Stage5DynamicCriterionResult {
  assessment: Stage5Assessment
  result: Stage5DynamicResult
}

export interface Stage5DynamicComputeResult {
  model_code: string
  result: Stage5DynamicResult
}

export interface Stage5TechnicalSensor {
  name: string
  target_class: string
  r0: number | null
  corrections: Record<string, number>
  range_model: string
  range_condition: string
  v_ku: number | null
  v_oa: number | null
  approval_phi: string
  theta_oa_working: number | null
  r_det: number | null
  sigma?: number | null
  l95?: number | null
  bandwidth?: number | null
  eta?: number | null
}

export interface Stage5TechnicalResult {
  r_det: number | null
  sensors: Stage5TechnicalSensor[]
  checks: Stage5DynamicCheck[]
  theta_technical: number | null
  theta_oa: number | null
  v_max: number | null
  ok: boolean
  steps: { step: string; label: string; value: number | string | null; unit: string; message: string }[]
  parameter_code: string
  unit: string
  operator: string
  mode: string
  model_code: string
  combine: string
}

export interface Stage5TechnicalCriterionResult {
  assessment: Stage5Assessment
  result: Stage5TechnicalResult
}

export interface Stage5RiskHazard {
  name: string
  severity_class: string
  threshold_type: 'F_пр' | 'F_нд' | string
  f0: number | null
  f0_source: string
  kappas: { name: string; value: number; source: string }[]
  kappa_product: number | null
  kappa_v: number | null
  v: number | null
  f_conditions: number | null
  zone: 'acceptable' | 'alarp' | 'unacceptable' | string
  zone_label: string
  v_risk: number | null
  v_risk_oe: number | null
  v_risk_oa: number | null
}

export interface Stage5RiskResult {
  hazards: Stage5RiskHazard[]
  theta_risk: number | null
  theta_oe_risk: number | null
  theta_oa_risk: number | null
  f_oa: boolean
  f_oe: boolean
  f_pr: number
  f_nd: number
  v0: number
  a0: number
  for_oa: boolean
}

export interface Stage5RiskCriterionResult {
  assessment: Stage5Assessment
  result: Stage5RiskResult
}

export interface Stage5BoundaryAttribute {
  id: number
  pair_id: number
  attribute_code: string
  condition_operator: string
  unit: string | null
  theta_norm: number | null
  theta_dynamic: number | null
  theta_technical: number | null
  theta_risk: number | null
  theta_final: number | null
  theta_oa: number | null
  k_star: string | null
  rounding_step: number
  sources: {
    criterion: string
    label: string
    value: number | null
    source_ref: string | null
    parameter_code: string | null
    operator: string | null
    updated_at: string | null
  }[]
  oa_condition: {
    operator?: string
    thresholds?: { criterion: string; value: number }[]
    explicit?: number | null
    value?: number | null
    nested?: boolean
  }
  steps: Record<string, unknown>[]
  notes: string
  updated_at: string | null
}

export interface Stage5FinalBoundary {
  pair_id: number
  pair_code: string
  attributes: Stage5BoundaryAttribute[]
  problems: string[]
  complete: boolean
}

export interface Stage5Summary {
  pairs_count: number
  normative_count: number
  dynamic_count: number
  complete_pairs_count: number
  technical_count?: number
  risk_count?: number
  final_count?: number
  complete_final_count?: number
  priority_counts: Record<string, number>
  priority_labels: Record<string, string>
  criteria: StageCriterion[]
  errors: string[]
  dynamic_model: string
  dynamic_models: { code: string; label: string }[]
  dynamic_defaults: Record<string, number | string>
  final_checks?: Record<string, unknown>[]
  final_criteria?: StageCriterion[]
  ooa_count?: number
  boundary_register_count?: number
  alignment_count?: number
  expert_reviews_count?: number
  open_reviews_count?: number
  approved?: boolean
  progress?: {
    stage: string
    status: StageProgressStatus
    version: string | null
    approved_by_id: number | null
    approved_at: string | null
  }
  ooa_defaults?: Record<string, number>
  expert_questions?: { code: string; text: string }[]
}

export interface Stage5Ooa {
  id: number | null
  pair_id: number
  pair_code: string
  event_text: string
  control_config: string
  ksr_calc: string
  ksr_sec: number | null
  mvr_sec: number | null
  delta_sec: number | null
  transfer_time_sec: number | null
  ooa: boolean
  mode: string
  v_lim: number | null
  inputs: Record<string, unknown>
  notes: string
  updated_at: string | null
  recommended_mode: string
  mvr_plus_delta_sec: number | null
  defaults: Record<string, number>
}

export interface Stage5BoundaryRegisterEntry {
  id: number
  pair_id: number
  attribute_code: string
  condition_operator: string
  theta_star: number | null
  k_star: string | null
  boundary_class: string
  buffer_beta: number | null
  theta_pred: number | null
  hysteresis_h: number | null
  theta_return: number | null
  strategy: string
  control_method: string
  measure: string
  observability_ok: boolean
  traceability: {
    norm?: string
    calculation?: string
    classification_version?: string
    sigma_a?: number
    beta_formula?: string
    [key: string]: unknown
  }
  unit: string | null
  notes: string
  updated_at: string | null
  hysteresis_min: number | null
  hysteresis_ok: boolean | null
}

export interface Stage5Alignment {
  pair_id: number
  pair_code: string
  fo_mode: string
  boundary_mode: string | null
  ooa: boolean | null
  ksr_sec: number | null
  mvr_plus_delta_sec: number | null
  has_discrepancy: boolean
  discrepancy: string
  recommended_decision: string
  recommended_target_stage: string
  decision: string
  conditions: string
  target_stage: string
  done: boolean
  notes: string
  aligned: boolean
  saved: boolean
  updated_at: string | null
}

export interface Stage5Review {
  id: number
  project_id: number
  stage: string
  expert: string
  remark: string
  remark_type: string
  remark_type_label: string
  action: string
  return_step: string
  status: 'open' | 'closed'
  status_label: string
  created_at?: string | null
  closed_at?: string | null
}

export interface Stage5ApproveResult {
  stage: string
  status: string
  version: string | null
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

// ---------------------------------------------------------------------------
// Этап 6. Деградация и отказы
// ---------------------------------------------------------------------------

export type Stage6Priority = 'high' | 'medium' | 'low'

export interface Stage6Event {
  id: number
  project_id: number
  code: string
  group: string
  group_label: string
  name: string
  failed_elements: string[]
  detection_method: string
  affected_functions: string[]
  phase_codes: string[]
  consequence_cascade: string
  severity_s: number
  occurrence_o: number
  detection_d: number
  rpn: number
  priority: Stage6Priority
  priority_label: string
  nud_type: string | null
  nud_label: string
  nud_agent: string | null
  reaction: string | null
  reaction_label: string
  event_class: string | null
  notes: string
  created_at?: string | null
  updated_at?: string | null
}

export interface Stage6Coverage {
  path_sets_count: number
  elements_total: number
  elements: string[]
  covered_elements: string[]
  uncovered_elements: string[]
  complete: boolean
  events_count: number
}

export interface Stage6DegradedCharacteristic {
  id: number
  project_id: number
  state_code: string
  event_codes: string[]
  function_code: string
  remaining_path_set: string
  range_value: number | null
  accuracy_value: number | null
  delay_value: number | null
  single_sensor_factor: number
  double_failure_prob: number | null
  double_failure_common_cause: boolean
  is_significant: boolean
  lambda_i: number | null
  lambda_j: number | null
  t_operation: number | null
  p_star: number | null
  notes: string
  updated_at: string | null
}

export interface Stage6RodAssessment {
  id: number
  project_id: number
  state_code: string
  event_codes: string[]
  function_code: string
  phase_code: string
  recalculated_threshold: number | null
  rule_expression: ConditionExpression | null
  mode: string
  ooa_in_rod: boolean
  boundary_class: string
  strategy: string
  rod_empty: boolean
  monotonicity_ok: boolean | null
  composition_ok: boolean | null
  reaction: string
  reaction_label: string
  required_fallback: string
  functioning_functions: string[]
  requirement_ref: string
  notes: string
  updated_at: string | null
}

export interface Stage6RodCheck {
  monotonicity_ok: boolean
  composition_ok: boolean
  violations: {
    type?: string
    state?: string
    base_state?: string
    message: string
  }[]
  monotonicity_violations: { message: string }[]
  composition_violations: { message: string }[]
  states_count: number
  checked_monotonicity_pairs: number
  checked_composition_states: number
}

export interface Stage6RecoveryCondition {
  id: number
  project_id: number
  event_code: string
  return_condition_text: string
  t_rec_sec: number
  hysteresis: number
  confirmation_who: string
  notes: string
  updated_at: string | null
}

export interface Stage6Detector {
  id: number
  project_id: number
  code: string
  quantity: string
  source1_sigma: number
  source2_sigma: number
  alpha: number
  n_consecutive: number
  tick_sec: number
  drift_rate: number
  threshold_value: number
  detection_time_sec: number
  drift_at_detection: number
  width_margin: number | null
  mvr_sec: number | null
  delta_sec: number | null
  mvr_plus_delta_sec: number | null
  condition_ok: boolean | null
  width_margin_ok: boolean | null
  requirement_text: string
  notes: string
  updated_at: string | null
}

export interface Stage6Indicator {
  id: number
  project_id: number
  transition: string
  intensity_per_hour: number
  source: string
  notes: string
  updated_at: string | null
}

export interface Stage6MarkovResult {
  t_end: number
  lambda?: number | null
  mu?: number | null
  nu?: number | null
  xi?: number | null
  probabilities: Record<string, number>
  p0: number | null
  p1: number | null
  p2: number | null
  p3: number | null
  p_fallback: number | null
  expected_transitions: number | null
  probability_sum: number | null
  formula: string
}

export interface Stage6Review {
  id: number
  project_id: number
  stage: string
  expert: string
  remark: string
  remark_type: string
  remark_type_label: string
  action: string
  return_step: string
  status: 'open' | 'closed'
  status_label: string
  created_at?: string | null
  closed_at?: string | null
}

export interface Stage6Summary {
  events_count: number
  coverage: Stage6Coverage
  degraded_count: number
  significant_double_failures: number
  rod_count: number
  recovery_count: number
  detectors_count: number
  detectors_ok_count: number
  indicators_count: number
  criteria: StageCriterion[]
  rod_check: Stage6RodCheck
  markov: Stage6MarkovResult | null
  markov_missing: string[]
  defaults: Record<string, number>
  expert_reviews_count: number
  open_reviews_count: number
  approved: boolean
  progress: StageProgress & { version?: string | null }
  expert_questions: { code: string; text: string }[]
}

export interface Stage6ApproveResult {
  stage: string
  status: string
  version: string | null
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

// ---------------------------------------------------------------------------
// Этап 7. Композиция ПУЭ и передача управления
// ---------------------------------------------------------------------------

export type Stage7ModeArea = 'ooa' | 'oep_non_ooa' | 'outside_oep'

export interface Stage7PueCell {
  id: number
  project_id: number
  phase_code: string
  situation_text: string
  function_code: string
  agent: string
  mode_area: Stage7ModeArea
  mode_area_label: string
  system_mode: string
  ksr_system_sec: number | null
  y1_ok: boolean
  y2_ok: boolean
  notes: string
  updated_at?: string | null
}

export interface Stage7PueViolation {
  code: string
  phase_code: string
  situation_text: string
  function_code: string
  message: string
}

export interface Stage7PueGroup {
  phase_code: string
  situation_text: string
  system_mode: string
  ksr_system_sec: number | null
  y1_ok: boolean
  y2_ok: boolean
  functions: { function_code: string; mode_area: string; function_mode: string }[]
}

export interface Stage7ComposeResult {
  cells: Stage7PueCell[]
  violations: Stage7PueViolation[]
  y1_ok: boolean
  y2_ok: boolean
  groups: Stage7PueGroup[]
  phases_count: number
  cells_count: number
}

export interface Stage7TmrModel {
  beta0: number
  beta1: number
  beta2: number
  beta3: number
  sigma: number
  q: number
  delta_sec: number
  t_per_sec: number
  preliminary_mvr_sec: number
  q_hard: number
}

export interface Stage7TmrFactors {
  n_vehicles: number | null
  notification_type: string | null
  parallel_task: boolean | string | null
}

export interface Stage7TmrMeasurement {
  id: number
  project_id: number
  factors: Stage7TmrFactors
  trials: number
  median_sec: number | null
  empirical_quantile_sec: number | null
  model_mvr_sec: number | null
  model_mvr_raw_sec: number | null
  ln_mvr: number | null
  z_q: number | null
  x_type: number
  x_load: number
  accepted_mvr_sec: number | null
  delta_sec: number | null
  preliminary_mvr_sec: number | null
  exceeds_preliminary: boolean | null
  q: number
  notes: string
  created_at?: string | null
  updated_at?: string | null
}

export interface Stage7FallbackState {
  id: number
  project_id: number
  code: string
  name: string
  level: 'mrc' | 'emergency' | string
  level_label: string
  phase_codes: string[]
  required_functions: string[]
  time_to_reach_sec: number | null
  hold_time_sec: number | null
  next_on_expiry: string
  independent_functions_ok: boolean
  notes: string
  updated_at?: string | null
}

export interface Stage7FallbackPhaseCheck {
  phase_code: string
  has_mrc: boolean
  has_emergency: boolean
  mrc_codes: string[]
  emergency_codes: string[]
  independent_functions_ok: boolean
}

export interface Stage7FallbackCheck {
  ok: boolean
  phases: Stage7FallbackPhaseCheck[]
  violations: { type: string; message: string; phase_code?: string }[]
  states_count: number
  events_uncovered: string[]
}

export interface Stage7Transition {
  id: number
  project_id: number
  number: number
  from_state: string
  to_state: string
  condition_text: string
  condition_expr: Record<string, unknown> | null
  timer_name: string
  min_time_sec: number
  action: string
  human_confirmation: boolean
  automaton_scope: string
  enabled: boolean
  notes: string
  updated_at?: string | null
}

export interface Stage7TransitionValidation {
  valid: boolean
  violations: { type: string; message: string }[]
  transitions_count: number
  states: string[]
}

export interface Stage7KsrStates {
  states: Record<string, number | null>
  targets: string[]
  transitions_count: number
  formula: string
}

export interface Stage7RequestPoint {
  id: number
  project_id: number
  boundary_or_state: string
  pair_id: number | null
  v: number
  d_rs: number
  t_per: number
  d_req: number | null
  ksr_sec: number | null
  mvr_plus_delta_sec: number | null
  satisfied: boolean | null
  measure: string
  notes: string
  updated_at?: string | null
}

export interface Stage7RequestPointComputed {
  v: number
  mvr_sec: number
  delta_sec: number
  mvr_plus_delta_sec: number
  t_per_sec: number
  d_rs_m: number
  reaction_distance_m: number
  transfer_distance_m: number
  maneuver_distance_m: number
  d_req_m: number
  ksr_sec: number | null
  satisfied: boolean | null
  transfer_ok: boolean | null
  formula: string
  substitution: string
}

export interface Stage7FormalCheckReport {
  id: number
  project_id: number
  automaton: string
  property_code: string
  property_text: string
  result: boolean
  counterexample: string
  fix: string
  rechecked: boolean
  checked_at?: string | null
  name?: string
  details?: string
}

export type Stage7MapMode = 'ОА' | 'КУ' | 'НУ' | 'РС' | '×'

export interface Stage7MapCell {
  id: number
  project_id: number
  condition_key: string
  start_pos: number
  end_pos: number
  length: number
  phase_code: string
  section_code: string | null
  node_code: string | null
  mode: Stage7MapMode
  mode_label: string
  v_lim: number | null
  request_point: number | null
  time_sec: number | null
  created_at: string | null
}

export interface Stage7OaShare {
  id: number | null
  project_id: number
  condition_key: string
  has_map: boolean
  rho_time: number
  rho_length: number
  target_rho: number | null
  target_defined: boolean
  n_ho: number
  n_transitions: number
  meets_target: boolean
  total_length: number
  total_time_sec: number
  cells_count: number
  notes: string
  updated_at: string | null
}

export interface Stage7MapSettings {
  map_cell_size: number
  target_oa_share: number | null
  condition_keys: string[]
  condition_keys_source: 'settings' | 'stage3'
  l_min: number
}

export interface Stage7RemovedShort {
  start: number
  end: number
  length: number
  from_mode: Stage7MapMode
  to_mode: Stage7MapMode
}

export interface Stage7KeptShort {
  start: number
  end: number
  length: number
  mode: Stage7MapMode
}

export interface Stage7MapBuildResult {
  condition_key: string
  cell_size: number
  l_min: number
  cells: Stage7MapCell[]
  share: Stage7OaShare
  removed_short: Stage7RemovedShort[]
  kept_short: Stage7KeptShort[]
  warnings: string[]
}

export type Stage7KStar = 'normative' | 'dynamic' | 'technical' | 'risk'
export type Stage7MeasureStatus = 'proposed' | 'accepted' | 'rejected'

export interface Stage7ExpansionMeasure {
  id: number
  project_id: number
  condition_key: string
  section_label: string
  k_star: Stage7KStar | ''
  k_star_label: string
  measure: string
  expected_effect: string
  addressee: string
  addressee_label: string
  status: Stage7MeasureStatus
  status_label: string
  notes: string
  updated_at: string | null
}

export interface Stage7ExpansionSuggestion {
  condition_key: string
  section_label: string
  start: number
  end: number
  length: number
  length_share: number
  phase_codes: string[]
  modes: Stage7MapMode[]
  k_star: Stage7KStar | ''
  k_star_label: string
  pair_codes: string[]
  corrected_functions: string[]
  measure: string
  expected_effect: string
  addressee: string
  addressee_label: string
}

export type Stage7RequirementGroup = 'control_center' | 'hmi' | 'communication'

export interface Stage7Requirement {
  id: number
  project_id: number
  number: number
  group: Stage7RequirementGroup
  group_label: string
  requirement: string
  justification: string
  comm_quality_level: number | null
  allowed_phases: string[]
  alternative: string
  notes: string
  updated_at: string | null
}

export interface Stage7CommLevel {
  level: number
  label: string
  has_rule: boolean
  source: 'requirements' | 'rod_assessments' | null
  requirement_numbers: number[]
  allowed_phases: string[]
  rod_states: string[]
}

export interface Stage7CommCheck {
  ok: boolean
  levels: Stage7CommLevel[]
  gaps: number[]
  messages: string[]
}

export interface Stage7ExpertQuestion {
  code: string
  text: string
  return_step: string
}

export interface Stage7Review {
  id: number
  project_id: number
  stage: string
  expert: string
  remark: string
  remark_type: string
  remark_type_label: string
  action: string
  return_step: string
  status: 'open' | 'closed'
  status_label: string
  created_at: string | null
  closed_at: string | null
}

export interface Stage7ApproveResult {
  stage: string
  status: string
  version: string
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

export interface Stage7Summary {
  pue_cells_count: number
  y1_ok: boolean
  y2_ok: boolean
  tmr_count: number
  accepted_mvr_sec: number | null
  mvr_sec: number
  delta_sec: number
  mvr_plus_delta_sec: number
  preliminary_mvr_sec: number
  fallback_count: number
  fallback_check: Stage7FallbackCheck
  transitions_count: number
  states: string[]
  ksr_states: Record<string, number | null>
  request_points_count: number
  request_points_ok: number
  formal_checks_count: number
  formal_checks_passed: number
  criteria: StageCriterion[]
  defaults: Record<string, unknown>
  conditions: Stage7OaShare[]
  map_cells_count: number
  expansion_measures_count: number
  requirements_count: number
  comm_check: Stage7CommCheck
  expert_reviews_count: number
  open_reviews_count: number
  expert_questions: Stage7ExpertQuestion[]
  approved: boolean
  progress: StageProgress & { version?: string | null }
}

export type Stage8SpecStatus = 'draft' | 'published' | 'pending_approval' | 'archived'
export type Stage8ChangeKind = 'major' | 'minor' | 'patch'
export type Stage8AssignmentMethod = 'restrictive' | 'permissive'
export type Stage8StatementKind =
  | 'accepting'
  | 'rejecting'
  | 'mode_rule'
  | 'narrowing_rule'
  | 'fallback_rule'
  | 'planned_exit'
export type Stage8SourceType =
  | 'requirement'
  | 'statement'
  | 'boundary'
  | 'calculation'
  | 'risk'
  | 'event'
  | 'test'
  | 'fallback'

export interface Stage8SourceRef {
  type: Stage8SourceType
  id?: number
  code?: string
}

export interface Stage8Statement {
  id: number
  specification_id: number
  pair_id: number | null
  code: string
  function_code: string
  phase_code: string
  kind: Stage8StatementKind
  kind_label: string
  mode: 'ОА' | 'КУ' | null
  expression: ConditionExpression | null
  boundary_class: string
  strategy: string
  control_method: string
  source_ref: Stage8SourceRef | null
  justification: string
  position: number
  updated_at: string | null
}

export interface Stage8Specification {
  id: number
  project_id: number
  version: string
  ontology_version: string
  status: Stage8SpecStatus
  status_label: string
  assignment_method: Stage8AssignmentMethod
  assignment_method_label: string
  change_kind: Stage8ChangeKind
  change_kind_label: string
  change_note: string
  version_rule: string
  created_by_id: number | null
  created_by_name: string | null
  approved_by_id: number | null
  approved_by_name: string | null
  created_at: string | null
  updated_at: string | null
  published_at: string | null
  statements_count: number
  checks_run: boolean
  checks_passed: boolean
  checks_current: boolean
  statements: Stage8Statement[] | null
}

export interface Stage8SpecificationCreated extends Stage8Specification {
  warnings: string[]
}

export interface Stage8Violation {
  number: number
  group: string
  group_label: string
  scope: number
  object: string
  statement_codes: string[]
  pair: string | null
  violation: string
  error_kind: string
  error_kind_label: string
  decision: string
  return_stage: number | null
  new_version: string | null
  status: 'open' | 'fixed'
}

export interface Stage8CheckGroup {
  group: string
  label: string
  scope: number
  violations_count: number
  passed: boolean
}

export interface Stage8KappaPair {
  pair: string
  required: number
  covered: number
  missing: string[]
}

export interface Stage8CheckSummary {
  fingerprint: string
  specification_version: string
  ontology_version: string
  statements_count: number
  pairs_count: number
  kappa_spec: number | null
  kappa_required: number
  kappa_covered: number
  kappa_pairs: Stage8KappaPair[]
  open_count: number
  fixed_count: number
  warnings: string[]
  groups: Stage8CheckGroup[]
}

export interface Stage8CheckReport {
  id: number
  specification_id: number
  specification_version: string
  run_at: string | null
  passed: boolean
  is_current: boolean
  results: Stage8Violation[]
  summary: Stage8CheckSummary
  created_by_id: number | null
  created_by_name: string | null
}

export interface Stage8Summary {
  has_specification: boolean
  versions_count: number
  has_draft: boolean
  published_version: string | null
  pending_approval_version: string | null
  latest_released_version: string | null
  active_ontology_version: string | null
  pairs_count: number
  specification: Stage8Specification | null
  checks_run: boolean
  checks_passed: boolean
  checks_current: boolean
  violations_count: number
  kappa_spec: number | null
  criteria: StageCriterion[]
  approved: boolean
  approved_at: string | null
  version: string | null
  monitor_count: number
  recorded_data_count: number
  views_count: number
  metrics_count: number
  measure_effects_count: number
  measure_effects_paid_back: number
  approval_remarks_count: number
  open_approval_remarks: number
}

export interface Stage8Compare {
  from_version: string
  to_version: string
  ontology_version: string
  added: string[]
  removed: string[]
  changed: { code: string; fields: string[] }[]
}

export type Stage8ViewType =
  | 'odd_card'
  | 'odd_map'
  | 'traceability_matrix'
  | 'monitor_config'
  | 'metrics_report'

export interface Stage8MonitorConfig {
  id: number
  project_id: number
  specification_id: number
  statement_id: number | null
  statement_code: string | null
  statement_kind: string | null
  statement_kind_label: string | null
  parameter_code: string
  source: string
  error_value: number
  frequency_hz: number | null
  fuzzy_support_low: number | null
  fuzzy_support_high: number | null
  fuzzy_core_low: number | null
  fuzzy_core_high: number | null
  lambda_out: number | null
  lambda_in: number | null
  thresholds_valid: boolean | null
  forecast_horizon_sec: number | null
  reaction: string
  request_rule: string
  tick_sec: number | null
  notes: string
  updated_at: string | null
}

export interface Stage8MonitorGenerateResult {
  created: Stage8MonitorConfig[]
  skipped: string[]
  warnings: string[]
  monitor: Stage8MonitorConfig[]
}

export interface Stage8RecordedData {
  id: number
  project_id: number
  specification_id: number
  group: string
  group_label: string
  composition: string
  frequency: string
  spec_version: string
  monitor_version: string
  purpose: string
  retention: string
  notes: string
  updated_at: string | null
}

export interface Stage8GeneratedView {
  id: number
  project_id: number
  specification_id: number
  view_type: Stage8ViewType
  view_type_label: string
  side: string
  side_label: string
  template: string
  template_version: string
  spec_version: string
  generated_at: string | null
  note: string
  payload: Record<string, unknown>
  content_md: string
}

export interface Stage8Metric {
  id: number
  project_id: number
  specification_id: number
  specification_version: string | null
  ontology_version: string | null
  condition_key: string
  navigation_share: number
  oa_length_pct: number
  oa_time_pct: number
  n_ho: number
  max_continuous_oa_sec: number
  p_x: number
  expected_metric: number | null
  expected_n_ho: number | null
  expected_oa_time_share: number | null
  exposure: number | null
  avg_mu: number | null
  targets: Record<string, unknown>
  goals_met: boolean
  condition_goals_met: boolean
  computed_at: string | null
  notes: string
}

export interface Stage8MeasureEffect {
  id: number
  project_id: number
  name: string
  condition_key: string
  delta_rho: number
  t_year_hours: number
  c_hour: number
  k_costs: number
  eta: number | null
  paid_back: boolean
  goal_met: boolean
  determining_criterion: string | null
  notes: string
  updated_at: string | null
}

export interface Stage8MeasureEffectInput {
  name: string
  condition_key?: string
  delta_rho: number
  t_year_hours: number
  c_hour: number
  k_costs: number
  determining_criterion?: string | null
  notes?: string
}

export interface Stage8ApprovalRemark {
  id: number
  project_id: number
  stage: string
  side: string
  side_label: string
  view: string
  view_label: string | null
  remark: string
  remark_type: string
  remark_type_label: string
  action: string
  return_step: string
  status: string
  status_label: string
  created_at: string | null
  closed_at: string | null
}

export interface Stage8ApprovalRemarkInput {
  side: string
  view?: string
  remark: string
  remark_type: string
  action?: string
  return_step?: string
  status?: string
}

export interface Stage8ApproveResult {
  stage: string
  status: string
  version: string
  specification_id: number | null
  specification_version: string | null
  ontology_version: string | null
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

export interface Stage8CompareMetrics {
  ontology_match: boolean
  from_version: string
  to_version: string
  ontology_version: string
  j_map: number | null
  j_odd: number | null
  added: string[]
  removed: string[]
  changed: { code: string; fields: string[] }[]
}

export type Stage9Group = 'inside' | 'buffer' | 'outside'
export type Stage9Result = 'passed' | 'failed' | 'partial'
export type Stage9CellStatus = 'passed' | 'partial' | 'failed' | 'not_applicable'
export type Stage9Level =
  | 'digital_twin'
  | 'onboard_stand'
  | 'model_tests'
  | 'full_scale'
  | 'trial_operation'
export type Stage9Cause =
  | 'overestimated_boundary'
  | 'system_defect'
  | 'model_error'
  | 'criterion_error'
  | 'classification_gap'
  | 'other'

export interface Stage9ScenarioFamily {
  id: number
  project_id: number
  code: string
  name: string
  base_situation: string
  competence: string
  modifiers: (string | Record<string, unknown>)[]
  mode: string
  phase_code: string
  system_state: string
  scenario_count: number
  cell_status: Record<string, Record<string, string>>
  notes: string
  updated_at: string | null
}

export interface Stage9BoundaryCheckPoint {
  id: number
  project_id: number
  family_id: number | null
  boundary_ref: string
  boundary_class: string
  theta: number
  beta: number
  sigma: number
  group: Stage9Group
  group_label: string
  attribute_value: number
  expected_reaction: string
  dynamic_rate: number | null
  runs: number
  result: Stage9Result | null
  result_label: string
  notes: string
}

export interface Stage9TestPlanItem {
  id: number
  project_id: number
  family_or_point: string
  level: Stage9Level
  level_label: string
  test_environment: string
  models_calibration: string
  tests_count: number
  due_date: string | null
  responsible: string
  notes: string
}

export interface Stage9TestProtocol {
  id: number
  project_id: number
  scenario: string
  level: Stage9Level
  level_label: string
  zone: Stage9Group
  zone_label: string
  success_criterion: string
  result: Stage9Result
  result_label: string
  failure_factor: string
  quality_metrics: Record<string, unknown>
  system_version: string
  spec_version: string
  statement_code: string | null
  boundary_ref: string | null
  notes: string
  created_at: string | null
}

export interface Stage9ProtocolStats {
  total: number
  passed: number
  failed: number
  partial: number
  success_rate: number
  by_zone: Record<string, { total: number; passed: number; failed: number; partial: number; success_rate: number }>
  by_level: Record<string, { total: number; passed: number; failed: number; partial: number; success_rate: number }>
}

export interface Stage9ChangeLogEntry {
  id: number
  project_id: number
  iteration: number
  cause: Stage9Cause
  cause_label: string
  change_description: string
  scenarios: unknown[]
  return_stage: string
  new_version: string
  entry_date: string | null
  notes: string
}

export interface Stage9OperationalDataCheck {
  id: number
  project_id: number
  condition_cell: string
  wc: number
  nc: number
  trips_in_data: number
  nc_ge_nmin: boolean
  required_tests: number
  targeted_plan: string
  notes: string
  updated_at: string | null
}

export interface Stage9CoverageAssessment {
  id: number
  project_id: number
  specification_version: string
  cov2: number
  covw: number
  cov_target: number
  cov2_ok: boolean
  covw_ok: boolean
  n_required: number
  cl: number
  p_fail: number
  mtbf_required_hours: number | null
  observations_total: number
  delta_k: number
  f1: number
  p_unseen: number
  p_unseen_max: number
  converged: boolean
  sufficient: boolean
  computed_at: string | null
}

export interface Stage9BoundaryCoverage {
  boundary_ref: string
  groups: string[]
  has_dynamic: boolean
  runs: number
  protocols: number
  required: number
  model_confirmed: boolean
  sufficient: boolean
}

export interface Stage9CoverageResult {
  cov2: number
  covw: number
  cov_target: number
  cov2_ok: boolean
  covw_ok: boolean
  has_plan: boolean
  covw_or_plan_ok: boolean
  nmin: number
  n_required: number
  cl: number
  p_fail: number
  mtbf_required_hours: number | null
  applicable_pairs: string[]
  checked_pairs: string[]
  uncovered_cells: { condition_cell: string; wc: number; nc: number; targeted_plan: string }[]
  boundaries: Stage9BoundaryCoverage[]
  boundaries_ok: boolean
  sufficient: boolean
}

export interface Stage9Convergence {
  delta_k: number
  f1: number
  N: number
  p_unseen: number
  p_unseen_max: number
  converged: boolean
  unseen_situations?: number
  iterations?: number
  latest_iteration?: number | null
}

export interface Stage9CoverageComputeResult {
  assessment: Stage9CoverageAssessment
  coverage: Stage9CoverageResult
  convergence: Stage9Convergence
}

export interface Stage9Summary {
  criteria: StageCriterion[]
  approved: boolean
  approved_at: string | null
  approved_by_id: number | null
  version: string | null
  families_count: number
  check_points_count: number
  plan_items_count: number
  protocols_count: number
  protocols_passed: number
  protocols_failed: number
  protocols_partial: number
  success_rate: number
  change_log_count: number
  operational_checks_count: number
  gaps_count: number
  coverage: Stage9CoverageResult
  convergence: Stage9Convergence
  coverage_assessment: Stage9CoverageAssessment | null
  settings: Record<string, unknown>
  ml_message: string
  ml_functions_registered: number
}

export interface Stage9ApproveResult {
  stage: string
  status: string
  version: string
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

export interface Stage10ArgumentNode {
  id: number
  project_id: number
  code: string
  node_type: string
  node_type_label: string
  statement: string
  level: number
  supported_by: string[]
  in_context_of: string[]
  aggregation: string
  aggregation_label: string
  confidence: number | null
  confidence_justification: string
  evidence_class: string | null
  evidence_class_label: string
  evidence_ref: unknown
  notes: string
  updated_at: string | null
}

export interface Stage10ArgumentViolation {
  code: string
  rule: string
  message: string
}

export interface Stage10ArgumentChecks {
  passed: boolean
  violations: Stage10ArgumentViolation[]
}

export interface Stage10Confidence {
  confidences: Record<string, number>
  c_G0: number
  c_target: number
  meets_target: boolean
}

export interface Stage10Sensitivity {
  base_c_G0: number
  c_target: number
  base_meets_target: boolean
  uniform_decreases: { decrease: number; c_g0: number }[]
  classes: { evidence_class: string; label?: string; delta: number; c_g0: number }[]
  most_influential: string[]
  max_uniform_decrease: number
  confidences: Record<string, number>
}

export interface Stage10EvidenceItem {
  id: number
  project_id: number
  code: string
  title: string
  evidence_class: string
  evidence_class_label: string
  source_stage: string
  source_form: string
  source_ref: unknown
  confidence: number
  confidence_justification: string
  depends_on: string[]
  notes: string
}

export interface Stage10EvidenceMatrixRow {
  goal_code: string | null
  goal_statement: string
  evidence_code: string
  title: string
  evidence_class: string
  evidence_class_label: string
  source_stage: string
  source_form: string
  confidence: number | null
  confidence_justification: string
  depends_on: string[]
}

export interface Stage10EvidenceMatrix {
  rows: Stage10EvidenceMatrixRow[]
  evidence_count: number
  goals_without_evidence: string[]
}

export interface Stage10TraceabilityStatement {
  statement_id: number
  code: string
  function_code: string
  phase_code: string
  kind: string
  mode: string | null
  parameter_codes: string[]
  complete: boolean
  links: Record<string, boolean>
}

export interface Stage10Traceability {
  tau_tr: number
  total: number
  complete: number
  specification_id: number | null
  specification_version: string | null
  statements: Stage10TraceabilityStatement[]
}

export interface Stage10GapJustification {
  id: number
  project_id: number
  gap_id: number | null
  ml_function_code: string | null
  decision: string
  decision_label: string
  criterion: string
  evidence_ref: unknown
  argument_node_code: string
  regulator_agreed: boolean
  notes: string
  updated_at: string | null
}

export interface Stage10SafetyCaseDocument {
  id: number
  project_id: number
  number: number
  title: string
  responsible_role: string
  source_stage: string
  version: string
  doc_date: string | null
  notes: string
}

export interface Stage10NestingCheck {
  id: number
  project_id: number
  element_type: string
  element_type_label: string
  element_code: string
  key_attributes: Record<string, unknown>
  approved_parameters: Record<string, unknown>
  nested: boolean
  reason: string
  repeated_stages: string[]
  notes: string
}

export interface Stage10NestingEvaluate {
  nested: boolean
  manual: boolean
  reason: string
  repeated_stages: string[]
}

export interface Stage10SupervisionAction {
  id: number
  project_id: number
  action: string
  roles: Record<string, string>
  notes: string
  valid: boolean
}

export interface Stage10StatControl {
  id: number
  project_id: number
  specification_version: string
  period_label: string
  lambda0: number
  t_period: number
  x_actual: number
  expected: number
  ucl: number
  cusum_c: number
  k_value: number
  h_value: number
  signal: boolean
  notes: string
}

export interface Stage10StatControlCompute {
  expected: number
  ucl: number
  cusum_c: number
  k_value: number
  h_value: number
  signal: boolean
}

export interface Stage10ChangeRecord {
  id: number
  project_id: number
  number: number
  initiator: string
  changed_elements: string
  impact_down: string
  impact_up: string
  change_class: string
  change_class_label: string
  repeated_stages: string[]
  repeated_scenarios: string[]
  version: string
  regulator_decision: string
  notes: string
  created_at: string | null
}

export interface Stage10Review {
  id: number
  project_id: number
  stage: string
  expert: string
  remark: string
  remark_type: string
  action: string
  return_step: string
  context: string | null
  status: string
  created_at: string | null
  closed_at: string | null
}

export interface Stage10Summary {
  criteria: StageCriterion[]
  approved: boolean
  approved_at: string | null
  approved_by_id: number | null
  version: string | null
  approved_spec_version: string | null
  c_target: number
  argument: {
    nodes_count: number
    evidence_count: number
    violations: Stage10ArgumentViolation[]
    confidence: Stage10Confidence | null
    confidence_error: string | null
    sensitivity: Stage10Sensitivity | null
  }
  traceability: Stage10Traceability
  counts: {
    gap_justifications: number
    gaps: number
    documents: number
    nesting_checks: number
    supervision_actions: number
    stat_control: number
    change_records: number
    reviews_total: number
    reviews_open: number
  }
  specification: {
    id: number | null
    version: string | null
    status: string | null
  }
}

export interface Stage10ApproveResult {
  stage: string
  status: string
  version: string
  approved_spec_version: string | null
  approved_spec_status: string | null
  criteria: StageCriterion[]
  snapshot: Record<string, unknown> | null
  approved_by_id: number | null
  approved_at: string | null
  updated_at: string | null
}

export type StageStatus = 'draft' | 'in_progress' | 'approved'

export interface DashboardStage {
  stage: number
  title: string
  short: string
  status: StageStatus
  passed_criteria: number | null
  total_criteria: number | null
  approved_at: string | null
}

export interface ProjectDashboard {
  project: {
    id: number
    name: string
    description: string
    status: string
    transport_profile_id: number
    transport_profile_code: string
    transport_profile_name: string
    owner_id: number
    owner_name: string | null
    role: ProjectRole
    role_label: string
    members_count: number
    created_at: string
    updated_at: string
  }
  stages: DashboardStage[]
  classification: {
    count: number
    active: {
      id: number
      name: string
      version: string
      status: string
      parameters_count: number
      significant_count: number
    } | null
  }
  open_feedback: number
  open_expert_reviews: number
  pending_specifications: number
  next_step: { stage: number; title: string; route: string } | null
}

export interface SearchResult {
  entity_type: string
  id: number
  code: string
  title: string
  subtitle: string
  route: string
}

export interface TraceabilityRow {
  statement_code: string
  pair: string | null
  function_code: string
  phase_code: string
  parameter_codes: string[]
  norm_ref: string | null
  boundary_ref: string | null
  justification: string | null
  test_refs: string[]
  evidence_refs: string[]
  argument_goals: string[]
  complete: boolean
}

export interface ChangelogEntry {
  source: string
  version: string | null
  title: string
  description: string
  date: string | null
  user: string | null
}

export interface ExportRegistryInfo {
  key: string
  title: string
  count: number
}
