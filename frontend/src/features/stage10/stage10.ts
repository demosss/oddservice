export const NODE_TYPE_OPTIONS = ['goal', 'strategy', 'context', 'assumption', 'evidence'] as const

export const NODE_TYPE_LABELS: Record<string, string> = {
  goal: 'Цель',
  strategy: 'Стратегия',
  context: 'Контекст',
  assumption: 'Допущение',
  evidence: 'Свидетельство',
}

export const EVIDENCE_CLASS_OPTIONS = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9'] as const

export const EVIDENCE_CLASS_LABELS: Record<string, string> = {
  E1: 'Процесс управления ОЭП',
  E2: 'Нормы и стандарты',
  E3: 'Данные',
  E4: 'Межотраслевое признание',
  E5: 'Экспертная оценка',
  E6: 'Анализ слабостей',
  E7: 'Сценарии',
  E8: 'Полевые данные',
  E9: 'Мониторинг',
}

export const AGGREGATION_OPTIONS = ['independent', 'necessary', 'none'] as const

export const AGGREGATION_LABELS: Record<string, string> = {
  independent: 'Независимые',
  necessary: 'Необходимые',
  none: 'Не задано',
}

export const GAP_DECISION_OPTIONS = [
  'replacement',
  'mode_restriction',
  'exclusion_from_tod',
  'assumption',
] as const

export const GAP_DECISION_LABELS: Record<string, string> = {
  replacement: 'Эквивалентная замена',
  mode_restriction: 'Ограничение режима',
  exclusion_from_tod: 'Исключение из ЦОЭ',
  assumption: 'Допущение до изменения нормы',
}

export const CHANGE_CLASS_OPTIONS = ['major', 'medium', 'minor'] as const

export const CHANGE_CLASS_LABELS: Record<string, string> = {
  major: 'Старший',
  medium: 'Средний',
  minor: 'Младший',
}

export const CHANGE_CLASS_STAGES: Record<string, string[]> = {
  major: ['5', '6', '7', '8', '9'],
  medium: ['9'],
  minor: [],
}

export const ELEMENT_TYPE_OPTIONS = ['section', 'node', 'config', 'control'] as const

export const ELEMENT_TYPE_LABELS: Record<string, string> = {
  section: 'Участок маршрута',
  node: 'Узел маршрута',
  config: 'Конфигурация системы',
  control: 'Организация контроля',
}

export const RACI_ROLE_KEYS = ['regulator', 'infrastructure', 'owner', 'integrator', 'control_center'] as const

export const RACI_ROLE_LABELS: Record<string, string> = {
  regulator: 'Регулятор',
  infrastructure: 'Инфраструктура',
  owner: 'Владелец',
  integrator: 'Интегратор',
  control_center: 'Оператор центра управления',
}

export const RACI_VALUE_OPTIONS = ['R', 'A', 'C', 'I'] as const

export const TRACE_LINK_KEYS = [
  'norm',
  'phase',
  'function',
  'parameter',
  'boundary',
  'justification',
  'scenario',
  'evidence',
  'argument_goal',
] as const

export const TRACE_LINK_LABELS: Record<string, string> = {
  norm: 'Норма',
  phase: 'Фаза',
  function: 'Функция',
  parameter: 'Параметр',
  boundary: 'Граница',
  justification: 'Обоснование',
  scenario: 'Сценарий',
  evidence: 'Свидетельство',
  argument_goal: 'Цель аргумента',
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return value.toLocaleString('ru-RU', { maximumFractionDigits: digits })
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return `${(value * 100).toLocaleString('ru-RU', { maximumFractionDigits: digits })} %`
}

export function parseList(text: string): string[] {
  return text
    .split(/[,\n;]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function parseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim()
  if (!trimmed) return {}
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return null
  } catch {
    return null
  }
}

export function formatJson(value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function nodeTypeClass(nodeType: string): string {
  switch (nodeType) {
    case 'goal':
      return 'border-transparent bg-sky-100 text-sky-800'
    case 'strategy':
      return 'border-transparent bg-violet-100 text-violet-800'
    case 'context':
      return 'border-transparent bg-muted text-muted-foreground'
    case 'assumption':
      return 'border-transparent bg-amber-100 text-amber-800'
    case 'evidence':
      return 'border-transparent bg-emerald-100 text-emerald-800'
    default:
      return 'border-input bg-background text-muted-foreground'
  }
}

export function raciValid(roles: Record<string, string>): boolean {
  const values = Object.values(roles)
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean)
  if (!values.length) return false
  if (values.some((value) => !['R', 'A', 'C', 'I'].includes(value))) return false
  return values.filter((value) => value === 'A').length === 1 && values.includes('R')
}
