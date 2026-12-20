import type { ChecklistAnswer, ExpertRoundDecision, HazardOperator, HazardousTerm, StageProgressStatus } from '@/types'

export const STAGE1_STATUS_LABELS: Record<StageProgressStatus, string> = {
  draft: 'Не начат',
  in_progress: 'В работе',
  approved: 'Утверждён',
}

export const CHECKLIST_ANSWER_LABELS: Record<ChecklistAnswer, string> = {
  covered: 'Учтено',
  not_applicable: 'Неприменимо',
}

export const DECISION_LABELS: Record<ExpertRoundDecision, string> = {
  accepted: 'Принято',
  repeat: 'Повторный тур',
}

export const HAZARD_OPERATORS: { value: HazardOperator; label: string }[] = [
  { value: '≥', label: '≥' },
  { value: '≤', label: '≤' },
  { value: '=', label: '=' },
  { value: '≠', label: '≠' },
  { value: 'in', label: 'in (входит в список)' },
  { value: 'not_in', label: 'not_in (не входит в список)' },
]

export function canonicalOperator(operator: string): HazardOperator {
  const aliases: Record<string, HazardOperator> = {
    '>=': '≥',
    '<=': '≤',
    '!=': '≠',
  }
  return aliases[operator] ?? (operator as HazardOperator)
}

export function formatHazardValue(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ')
  if (value === null || value === undefined) return ''
  return String(value)
}

export function formatHazardousTerm(term: HazardousTerm): string {
  return `${term.parameter_code} ${term.operator} ${formatHazardValue(term.value)}`
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return value.toFixed(digits)
}

export function parseHazardValue(raw: string, operator: HazardOperator): unknown {
  const text = raw.trim()
  if (operator === 'in' || operator === 'not_in') {
    return text
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => (item !== '' && !Number.isNaN(Number(item)) ? Number(item) : item))
  }
  if (text !== '' && !Number.isNaN(Number(text))) return Number(text)
  return text
}
