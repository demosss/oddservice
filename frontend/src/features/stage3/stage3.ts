import type {
  CoverageStatus,
  HierarchyLevel,
  IntervalUnit,
  NodeKind,
  OperationStage,
  PhaseKind,
  PlanningLevel,
  ReviewStatus,
  ReviewType,
  StageProgressStatus,
} from '@/types'

export const STAGE3_STATUS_LABELS: Record<StageProgressStatus, string> = {
  draft: 'Не начат',
  in_progress: 'В работе',
  approved: 'Утверждён',
}

export const HIERARCHY_LEVEL_LABELS: Record<HierarchyLevel, string> = {
  stage: 'Стадия эксплуатации',
  trip_stage: 'Этап рейса',
  phase: 'Фаза рейса',
}

export const HIERARCHY_LEVEL_OPTIONS: HierarchyLevel[] = ['stage', 'trip_stage', 'phase']

export const PHASE_KIND_LABELS: Record<PhaseKind, string> = {
  regular: 'Штатная',
  auxiliary: 'Вспомогательная',
  emergency: 'Нештатная',
}

export const PHASE_KIND_OPTIONS: PhaseKind[] = ['regular', 'auxiliary', 'emergency']

export const PLANNING_LEVEL_LABELS: Record<PlanningLevel, string> = {
  strategic: 'Стратегическое',
  tactical: 'Тактическое',
  operational: 'Оперативное',
}

export const PLANNING_LEVEL_OPTIONS: PlanningLevel[] = [
  'strategic',
  'tactical',
  'operational',
]

export const INTERVAL_UNIT_LABELS: Record<IntervalUnit, string> = {
  time: 'Время',
  distance: 'Координата',
}

export const NODE_KIND_LABELS: Record<NodeKind, string> = {
  place: 'Узел-место',
  obstacle: 'Узел-препятствие',
  waypoint: 'Путевая точка',
}

export const NODE_KIND_OPTIONS: NodeKind[] = ['place', 'obstacle', 'waypoint']

export const COVERAGE_STATUS_LABELS: Record<CoverageStatus, string> = {
  covered: 'Покрыт',
  not_covered: 'Не покрыт',
  ambiguous: 'Неоднозначен',
}

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  open: 'Открыто',
  closed: 'Закрыто',
}

export const REVIEW_STATUS_OPTIONS: ReviewStatus[] = ['open', 'closed']

export const REVIEW_TYPE_LABELS: Record<ReviewType, string> = {
  missed_condition: 'Пропущено условие среды',
  missed_situation: 'Пропущена ситуация с особыми задачами',
  mixed_tasks: 'В фазе смешаны разные задачи',
  minor_difference: 'Фазы различаются несущественно',
  other: 'Иное замечание',
}

export const REVIEW_TYPE_OPTIONS: ReviewType[] = [
  'missed_condition',
  'missed_situation',
  'mixed_tasks',
  'minor_difference',
  'other',
]

export const REVIEW_RETURN_STEP_OPTIONS = ['3.6', '3.7', '3.8', '3.9', 'other']

export const TIME_OF_DAY_OPTIONS = ['день', 'ночь', 'сумерки']

export function calculateExposure(timeShare: number, repeatability: number): number {
  if (!Number.isFinite(timeShare) || !Number.isFinite(repeatability)) return 0
  return Math.round(timeShare * repeatability * 1e6) / 1e6
}

export interface ExposureRowValues {
  exposure: number
  pathSharePercent: number
  timeSharePercent: number
  exposurePercent: number
}

export function buildExposureRow(record: {
  path_share: number
  time_share: number
  repeatability: number
  exposure?: number | null
}): ExposureRowValues {
  const exposure =
    record.exposure === null || record.exposure === undefined
      ? calculateExposure(record.time_share, record.repeatability)
      : record.exposure
  return {
    exposure,
    pathSharePercent: record.path_share * 100,
    timeSharePercent: record.time_share * 100,
    exposurePercent: exposure * 100,
  }
}

export interface ExposureSums {
  pathShareSum: number
  timeShareSum: number
  pathOk: boolean
  timeOk: boolean
  warnings: string[]
}

export function sumExposureShares(
  records: { path_share: number; time_share: number }[],
  tolerance = 0.01,
): ExposureSums {
  const pathShareSum =
    Math.round(records.reduce((total, item) => total + (item.path_share || 0), 0) * 1e6) / 1e6
  const timeShareSum =
    Math.round(records.reduce((total, item) => total + (item.time_share || 0), 0) * 1e6) / 1e6
  const pathOk = Math.abs(pathShareSum - 1) <= tolerance + 1e-9
  const timeOk = Math.abs(timeShareSum - 1) <= tolerance + 1e-9
  const warnings: string[] = []
  if (records.length === 0) {
    warnings.push('Записи экспозиции условий отсутствуют')
  }
  if (!pathOk) {
    warnings.push(
      `Сумма долей пути равна ${pathShareSum.toFixed(3)} и отличается от 1 более чем на ${tolerance}.`,
    )
  }
  if (!timeOk) {
    warnings.push(
      `Сумма долей времени равна ${timeShareSum.toFixed(3)} и отличается от 1 более чем на ${tolerance}.`,
    )
  }
  return { pathShareSum, timeShareSum, pathOk, timeOk, warnings }
}

export function stageRequiresPue(stage: Pick<OperationStage, 'functions'>): boolean {
  return stage.functions.some(
    (item) =>
      item.oe_required ||
      item.agent.toLocaleLowerCase('ru').includes('автомат') ||
      item.agent.trim().toLowerCase() === 'auto',
  )
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return Number(value).toFixed(digits)
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return `${(value * 100).toFixed(digits)} %`
}

export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '–'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export function parseCellValue(raw: string): unknown {
  const text = raw.trim()
  if (!text) return ''
  const normalized = text.replace(',', '.')
  if (/^-?\d+(\.\d+)?$/.test(normalized)) return Number(normalized)
  return text
}

export function parseJsonObject(raw: string): Record<string, unknown> | null {
  const text = raw.trim()
  if (!text) return {}
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    return null
  }
  return null
}

export function toJsonText(value: unknown): string {
  return JSON.stringify(value ?? {}, null, 2)
}

export function parseNumberList(raw: string): number[] {
  const delimiter = raw.includes(';') ? ';' : ','
  return raw
    .split(delimiter)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => Number(item.replace(',', '.')))
}

export function parseStringList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}
