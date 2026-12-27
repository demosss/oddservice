import type { ParameterDataType, ValueDomain } from '@/types'

export interface DatasetParameter {
  code: string
  name: string
  layer_code: string
  layer_name: string
  data_type: ParameterDataType
  unit: string | null
  value_domain: ValueDomain
  use_in_situations: boolean
  dataset_granularity: 'scene' | 'frame' | 'object'
  measurement: Record<string, unknown>
}

export interface DatasetObjectClass {
  id: number
  function_id: number
  code: string
  name: string
  geometry: 'bbox' | 'polygon'
  sotif_class: 'known_non_hazardous' | 'unknown' | 'known_hazardous'
  p_star: number | null
  alpha: number | null
  sort_order: number
}

export interface DatasetSpec {
  id: number
  function_id: number
  function_code: string
  function_name: string
  taxonomy_name: string
  temporal_extent: string
  spatial_extent: string
  measurement_values: Record<string, unknown>
  settings: Record<string, unknown>
  phases: { code: string; name: string }[]
  parameters: DatasetParameter[]
  object_classes: DatasetObjectClass[]
  metrics: {
    situations: number
    included_situations: number
    excluded_situations: number
    object_classes: number
    requirements: number
  }
}

export interface DatasetSituation {
  id: number
  function_id: number
  phase_code: string
  code: string
  values: Record<string, string | number | boolean>
  sort_order: number
  is_active: boolean
  is_excluded: boolean
  exclusion_reason: string
}

export interface DatasetRequirement {
  id: number
  situation_id: number
  situation_code: string
  phase_code: string
  object_class_id: number
  object_class_code: string
  object_class_name: string
  base_sotif_class: string
  final_sotif_class: string
  applied_rules: string[]
  p_star: number
  alpha: number
  n_min: number
  n_train: number
  g_min: number
  g_train: number
}

export type DatasetMatrixField = 'n_min' | 'n_train' | 'g_min' | 'g_train'

export const DATASET_MATRIX_LABELS: Record<DatasetMatrixField, string> = {
  n_min: 'Валидационные экземпляры nval',
  n_train: 'Обучающие экземпляры ntrain',
  g_min: 'Валидационные сцены gval',
  g_train: 'Обучающие сцены gtrain',
}

export const SOTIF_LABELS: Record<string, string> = {
  known_non_hazardous: 'Известная неопасная',
  unknown: 'Неопределённая / предосторожность',
  known_hazardous: 'Известная опасная',
}
