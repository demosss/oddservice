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
