import type {
  Stage8AssignmentMethod,
  Stage8ChangeKind,
  Stage8MeasureEffect,
  Stage8MonitorConfig,
  Stage8SourceRef,
  Stage8SourceType,
  Stage8StatementKind,
  Stage8ViewType,
  Stage8Violation,
} from '@/types'

export const KIND_OPTIONS: Stage8StatementKind[] = [
  'accepting',
  'rejecting',
  'mode_rule',
  'narrowing_rule',
  'fallback_rule',
  'planned_exit',
]

export const KIND_LABELS: Record<Stage8StatementKind, string> = {
  accepting: 'Принимающее',
  rejecting: 'Отвергающее',
  mode_rule: 'Правило режима',
  narrowing_rule: 'Правило сужения',
  fallback_rule: 'Переход в резервное состояние',
  planned_exit: 'Плановый выход по прогнозу',
}

export const MODE_RULE_MODES = ['ОА', 'КУ'] as const

export const BOUNDARY_CLASS_OPTIONS = ['жёсткая', 'оценочная', 'плановая'] as const

export const STRATEGY_OPTIONS = ['I', 'II', 'III', 'IV'] as const

export const SOURCE_TYPE_OPTIONS: Stage8SourceType[] = [
  'requirement',
  'statement',
  'boundary',
  'calculation',
  'risk',
  'event',
  'test',
  'fallback',
]

export const SOURCE_TYPE_LABELS: Record<Stage8SourceType, string> = {
  requirement: 'Требование',
  statement: 'Утверждение этапа 2',
  boundary: 'Граница этапа 5',
  calculation: 'Расчёт',
  risk: 'Риск',
  event: 'Событие деградации',
  test: 'Испытание',
  fallback: 'Резервное состояние',
}

export const ASSIGNMENT_OPTIONS: Stage8AssignmentMethod[] = ['restrictive', 'permissive']

export const ASSIGNMENT_LABELS: Record<Stage8AssignmentMethod, string> = {
  restrictive: 'Запретительный',
  permissive: 'Разрешительный',
}

export const CHANGE_KIND_OPTIONS: Stage8ChangeKind[] = ['patch', 'minor', 'major']

export const CHANGE_KIND_LABELS: Record<Stage8ChangeKind, string> = {
  major: 'Старший: расширение ОЭП, смена класса или стратегии, смена онтологии',
  minor: 'Средний: сужение ОЭП или добавление СОЭП',
  patch: 'Младший: редакционные изменения',
}

export const VERSION_RULE_TEXT =
  'Версия «старший.средний.младший». Старший номер вводится только после повторного одобрения этапом 10, средний сразу, младший для редакционных правок.'

export const GROUP_ORDER = [
  'types',
  'uniqueness',
  'nesting',
  'completeness',
  'traceability',
] as const

export const GROUP_LABELS: Record<string, string> = {
  types: 'Типы и области',
  uniqueness: 'Однозначность',
  nesting: 'Вложенность',
  completeness: 'Полнота',
  traceability: 'Прослеживаемость',
}

export function formatSourceRef(ref: Stage8SourceRef | null | undefined): string {
  if (!ref) return '–'
  const label = SOURCE_TYPE_LABELS[ref.type] ?? ref.type
  const identity = ref.code || (ref.id !== undefined ? `№ ${ref.id}` : '')
  return identity ? `${label}: ${identity}` : label
}

export function formatKappa(value: number | null | undefined): string {
  if (value === null || value === undefined) return '–'
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 3 })
}

export function parseSourceCode(raw: string): { id?: number; code?: string } {
  const text = raw.trim()
  if (!text) return {}
  if (/^\d+$/.test(text)) return { id: Number(text) }
  return { code: text }
}

export function sourceRefToInput(ref: Stage8SourceRef | null | undefined): string {
  if (!ref) return ''
  if (ref.code) return ref.code
  return ref.id !== undefined ? String(ref.id) : ''
}

export interface ViolationGroup {
  group: string
  label: string
  items: Stage8Violation[]
}

export function groupViolations(
  results: Stage8Violation[],
  groups: { group: string; label: string }[] = [],
): ViolationGroup[] {
  const order: string[] = [...GROUP_ORDER]
  const labels = new Map<string, string>(Object.entries(GROUP_LABELS))
  for (const item of groups) {
    labels.set(item.group, item.label)
    if (!order.includes(item.group)) order.push(item.group)
  }
  for (const item of results) {
    labels.set(item.group, item.group_label || labels.get(item.group) || item.group)
    if (!order.includes(item.group)) order.push(item.group)
  }
  return order.map((group) => ({
    group,
    label: labels.get(group) ?? group,
    items: results.filter((item) => item.group === group),
  }))
}

export const VIEW_TYPE_OPTIONS: Stage8ViewType[] = [
  'odd_card',
  'odd_map',
  'traceability_matrix',
  'monitor_config',
  'metrics_report',
]

export const VIEW_TYPE_LABELS: Record<Stage8ViewType, string> = {
  odd_card: 'Карточка ОЭП',
  odd_map: 'Карта ОЭП',
  traceability_matrix: 'Трассировочная матрица',
  monitor_config: 'Конфигурация монитора',
  metrics_report: 'Отчёт по метрикам',
}

export const VIEW_SIDE_OPTIONS = ['regulator', 'operator', 'developer', 'customer'] as const

export const VIEW_SIDE_LABELS: Record<string, string> = {
  regulator: 'Регулятор / классификационное общество',
  operator: 'Оператор ЦДУ / судоводитель',
  developer: 'Разработчик',
  customer: 'Эксплуатант / заказчик',
}

export const DEFAULT_VIEW_SIDE: Record<Stage8ViewType, string> = {
  odd_card: 'regulator',
  odd_map: 'operator',
  traceability_matrix: 'regulator',
  monitor_config: 'developer',
  metrics_report: 'customer',
}

export const RECORDED_GROUP_OPTIONS = ['toe', 'monitor', 'events', 'operator', 'system'] as const

export const RECORDED_GROUP_LABELS: Record<string, string> = {
  toe: 'ТОЭ',
  monitor: 'Монитор',
  events: 'События',
  operator: 'Оператор',
  system: 'Система',
}

export const REMARK_TYPE_OPTIONS = ['form', 'content'] as const

export const REMARK_TYPE_LABELS: Record<string, string> = {
  form: 'Форма',
  content: 'Содержание',
}

export const REMARK_STATUS_LABELS: Record<string, string> = {
  open: 'Открыто',
  closed: 'Снято',
}

/** Предупреждение монитора, когда не выполнено условие λ_out < λ_in. */
export function thresholdsWarning(
  row: Pick<Stage8MonitorConfig, 'lambda_out' | 'lambda_in'>,
): string | null {
  if (row.lambda_out === null || row.lambda_in === null) return null
  if (row.lambda_out < row.lambda_in) return null
  return `Нарушено условие λ_out < λ_in: λ_out = ${formatNumber(row.lambda_out)}, λ_in = ${formatNumber(row.lambda_in)}. Увеличьте порог возврата или уменьшите погрешность.`
}

/** Вывод об окупаемости меры по η = Δρ · T_год · c_ч / K. */
export function measurePaybackLabel(eta: number | null | undefined): string {
  if (eta === null || eta === undefined) return '–'
  return eta > 1 ? 'Мера окупается' : 'Мера не окупается'
}

export function isMeasurePaidBack(effect: Pick<Stage8MeasureEffect, 'eta'>): boolean {
  return effect.eta !== null && effect.eta !== undefined && effect.eta > 1
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined) return '–'
  return value.toLocaleString('ru-RU', { maximumFractionDigits: digits })
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return '–'
  return `${value.toLocaleString('ru-RU', { maximumFractionDigits: digits })} %`
}

export function formatFuzzyInterval(
  row: Pick<
    Stage8MonitorConfig,
    'fuzzy_support_low' | 'fuzzy_support_high' | 'fuzzy_core_low' | 'fuzzy_core_high'
  >,
): string {
  const hasSupport = row.fuzzy_support_low !== null || row.fuzzy_support_high !== null
  const hasCore = row.fuzzy_core_low !== null || row.fuzzy_core_high !== null
  if (!hasSupport && !hasCore) return '–'
  const support = `[${row.fuzzy_support_low ?? '–∞'}; ${row.fuzzy_support_high ?? '+∞'}]`
  const core = `[${row.fuzzy_core_low ?? '–∞'}; ${row.fuzzy_core_high ?? '+∞'}]`
  return `носитель ${support}, ядро ${core}`
}
