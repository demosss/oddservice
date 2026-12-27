export type WorkflowStatus = 'draft' | 'in_progress' | 'complete'

export interface WorkflowStep {
  key: 'classification' | 'phases' | 'systems' | 'boundaries' | 'dataset'
  number: number
  title: string
  route: string
  status: WorkflowStatus
  completed: number
  total: number
}

export interface WorkflowSummary {
  steps: WorkflowStep[]
  next_route: string | null
  metrics: {
    parameters: number
    phases: number
    systems: number
    functions: number
    boundary_pairs: number
    complete_boundaries: number
    total_boundaries: number
  }
}

export interface WorkflowPhase {
  id: number
  project_id: number
  code: string
  name: string
  phase_order: number
  tasks: string
  notes: string
}

export interface WorkflowSystem {
  id: number
  project_id: number
  parent_id: number | null
  code: string
  name: string
  kind: string
  notes: string
}

export interface WorkflowFunction {
  id: number
  project_id: number
  system_id: number | null
  system_name: string
  code: string
  name: string
  tasks: string
  phase_codes: string[]
  parameter_codes: string[]
  sort_order: number
  notes: string
}

export type CriterionKey = 'normative' | 'dynamic' | 'technical' | 'risk'

export interface WorkflowCriterionValue {
  value: number | null
  method: 'manual' | 'calculated' | null
  source: string
  inputs: Record<string, unknown>
  outputs: Record<string, unknown>
  updated_at: string | null
}

export interface WorkflowBoundaryRow {
  id: number
  pair_id: number
  parameter_code: string
  parameter_name: string
  unit: string | null
  condition_operator: '>=' | '<=' | '>' | '<'
  rounding_step: number
  normative: WorkflowCriterionValue
  dynamic: WorkflowCriterionValue
  technical: WorkflowCriterionValue
  risk: WorkflowCriterionValue
  final_value: number | null
  determining_criterion: CriterionKey | null
  complete: boolean
  notes: string
}

export interface WorkflowBoundaryPair {
  id: number
  code: string
  function_code: string
  function_name: string
  system_name: string
  phase_code: string
  phase_name: string
  is_active: boolean
  rows: WorkflowBoundaryRow[]
}

export interface WorkflowBoundaryWorkspace {
  pairs: WorkflowBoundaryPair[]
  metrics: {
    pairs: number
    parameters: number
    complete: number
    stale_pairs: number
  }
  dynamic_models: { code: string; name: string }[]
  default_dynamic_model: string
}

export interface WorkflowSyncResult {
  created: number
  updated: number
  total: number
}

export const CRITERION_LABELS: Record<CriterionKey, string> = {
  normative: 'Нормативный',
  dynamic: 'Динамический',
  technical: 'Технический',
  risk: 'Риск-ориентированный',
}
