import type {
  Stage9Cause,
  Stage9CellStatus,
  Stage9Group,
  Stage9Level,
  Stage9Result,
  Stage9ScenarioFamily,
} from '@/types'

export const GROUP_OPTIONS: Stage9Group[] = ['inside', 'buffer', 'outside']

export const GROUP_LABELS: Record<Stage9Group, string> = {
  inside: 'Внутри',
  buffer: 'Буфер',
  outside: 'Снаружи',
}

export const RESULT_OPTIONS: Stage9Result[] = ['passed', 'failed', 'partial']

export const RESULT_LABELS: Record<Stage9Result, string> = {
  passed: 'Пройдено',
  failed: 'Не пройдено',
  partial: 'Пройдено частично',
}

export const CELL_STATUS_OPTIONS: Stage9CellStatus[] = [
  'passed',
  'partial',
  'failed',
  'not_applicable',
]

export const CELL_STATUS_LABELS: Record<Stage9CellStatus, string> = {
  passed: 'Пройдено',
  partial: 'Пройдено частично',
  failed: 'Не пройдено',
  not_applicable: 'Не применимо',
}

export function cellStatusClass(status: string): string {
  switch (status) {
    case 'passed':
      return 'border-transparent bg-emerald-100 text-emerald-800'
    case 'partial':
      return 'border-transparent bg-amber-100 text-amber-800'
    case 'failed':
      return 'border-transparent bg-red-100 text-red-800'
    case 'not_applicable':
      return 'border-transparent bg-muted text-muted-foreground'
    default:
      return 'border-input bg-background text-muted-foreground'
  }
}

export const LEVEL_OPTIONS: Stage9Level[] = [
  'digital_twin',
  'onboard_stand',
  'model_tests',
  'full_scale',
  'trial_operation',
]

export const LEVEL_LABELS: Record<Stage9Level, string> = {
  digital_twin: 'Цифровой двойник',
  onboard_stand: 'Бортовой стенд',
  model_tests: 'Модельные испытания',
  full_scale: 'Натурные испытания',
  trial_operation: 'Опытная или теневая эксплуатация',
}

export const CAUSE_OPTIONS: Stage9Cause[] = [
  'overestimated_boundary',
  'system_defect',
  'model_error',
  'criterion_error',
  'classification_gap',
  'other',
]

export const CAUSE_LABELS: Record<Stage9Cause, string> = {
  overestimated_boundary: 'Завышенная граница',
  system_defect: 'Дефект системы',
  model_error: 'Ошибка модели',
  criterion_error: 'Ошибка критерия',
  classification_gap: 'Пробел классификации',
  other: 'Прочее',
}

export const MODE_OPTIONS = ['', 'ОА', 'КУ', 'НУ'] as const

export const OPERATOR_OPTIONS = ['>=', '>', '<=', '<', '≥', '≤'] as const

export interface BoundaryPointPreview {
  group: Stage9Group
  value: number
  label: string
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6
}

/** Шесть базовых точек проверки границы – зеркало backend-функции generate_boundary_points. */
export function generateBoundaryPoints(
  theta: number,
  beta: number,
  sigma: number,
  operator: string,
): BoundaryPointPreview[] {
  const op = operator.trim()
  const ge = op === '>=' || op === '>' || op === '≥'
  const le = op === '<=' || op === '<' || op === '≤'
  if (!ge && !le) return []
  const rows: [Stage9Group, number, string][] = ge
    ? [
        ['inside', theta + beta + sigma, 'θ + β + σ'],
        ['inside', theta + beta + 2 * sigma, 'θ + β + 2σ'],
        ['buffer', theta + beta / 2, 'θ + β/2'],
        ['buffer', theta + beta - sigma, 'θ + β − σ'],
        ['outside', theta - sigma, 'θ − σ'],
        ['outside', theta - 2 * sigma, 'θ − 2σ'],
      ]
    : [
        ['inside', theta - beta - sigma, 'θ − β − σ'],
        ['inside', theta - beta - 2 * sigma, 'θ − β − 2σ'],
        ['buffer', theta - beta / 2, 'θ − β/2'],
        ['buffer', theta - beta + sigma, 'θ − β + σ'],
        ['outside', theta + sigma, 'θ + σ'],
        ['outside', theta + 2 * sigma, 'θ + 2σ'],
      ]
  return rows.map(([group, value, label]) => ({ group, value: round6(value), label }))
}

export interface ConvergenceInputs {
  delta_k: number
  f1: number
  N: number
  p_unseen_max: number
  unseen_situations?: number
}

export interface ConvergenceResult {
  p_unseen: number
  converged: boolean
  reason: string
}

/** Расчёт сходимости итераций: Δk = 0 и Punseen = f1 / N ≤ P*u. */
export function computeConvergenceLocal(input: ConvergenceInputs): ConvergenceResult {
  const N = Number.isFinite(input.N) ? input.N : 0
  const f1 = Number.isFinite(input.f1) ? input.f1 : 0
  const delta = Number.isFinite(input.delta_k) ? input.delta_k : 0
  const pMax = Number.isFinite(input.p_unseen_max) ? input.p_unseen_max : 0.001
  const unseen = input.unseen_situations ?? 0
  const pUnseen = N > 0 ? Math.round((f1 / N) * 1e6) / 1e6 : 1
  const reasons: string[] = []
  if (N <= 0) reasons.push('нет накопленных наблюдений')
  if (delta !== 0) reasons.push(`Δk = ${delta}`)
  if (pUnseen > pMax + 1e-9) reasons.push(`Punseen = ${pUnseen} выше порога ${pMax}`)
  if (unseen > 0) reasons.push('продолжают появляться неописуемые ситуации')
  const converged = reasons.length === 0
  return {
    p_unseen: pUnseen,
    converged,
    reason: converged
      ? `Сходимость достигнута: Δk = 0, Punseen = ${formatNumber(pUnseen, 6)} ≤ ${formatNumber(pMax, 6)}`
      : `Сходимость не достигнута: ${reasons.join(', ')}`,
  }
}

export function modifierName(item: string | Record<string, unknown>): string {
  if (typeof item === 'string') return item.trim()
  for (const key of ['name', 'code', 'key', 'title']) {
    const value = item[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

export function modifierNames(family: Pick<Stage9ScenarioFamily, 'modifiers'>): string[] {
  const names: string[] = []
  for (const item of family.modifiers ?? []) {
    const name = modifierName(item)
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return value.toLocaleString('ru-RU', { maximumFractionDigits: digits })
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return `${(value * 100).toLocaleString('ru-RU', { maximumFractionDigits: digits })} %`
}

export function parseModifiersText(text: string): (string | Record<string, unknown>)[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('|').map((part) => part.trim())
      if (parts.length === 1) return parts[0]
      const modifier: Record<string, unknown> = { name: parts[0] }
      if (parts[1] !== undefined && parts[1] !== '' && Number.isFinite(Number(parts[1]))) {
        modifier.min = Number(parts[1])
      }
      if (parts[2] !== undefined && parts[2] !== '' && Number.isFinite(Number(parts[2]))) {
        modifier.max = Number(parts[2])
      }
      return modifier
    })
}

export function modifiersToText(family: Stage9ScenarioFamily | null): string {
  if (!family) return ''
  return (family.modifiers ?? [])
    .map((item) => {
      if (typeof item === 'string') return item
      const name = modifierName(item)
      const min = item.min
      const max = item.max
      if (min !== undefined || max !== undefined) {
        return `${name} | ${min ?? ''} | ${max ?? ''}`
      }
      return name
    })
    .join('\n')
}
