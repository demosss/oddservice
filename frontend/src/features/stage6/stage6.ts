import type { Stage6Priority } from '@/types'

export const STAGE6_STATUS_LABELS = {
  draft: 'Не начат',
  in_progress: 'В работе',
  approved: 'Утверждён',
} as const

export const GROUP_OPTIONS = [
  'sensors',
  'actuators_power',
  'computers_software',
  'communication',
  'human_agent',
  'external_systems',
  'cyber',
] as const

export const GROUP_LABELS: Record<string, string> = {
  sensors: 'Датчики',
  actuators_power: 'Исполнительные устройства и питание',
  computers_software: 'Вычислители и ПО',
  communication: 'Связь',
  human_agent: 'Человек-агент',
  external_systems: 'Внешние системы',
  cyber: 'Компьютерные инциденты',
}

export const EVENT_CLASS_OPTIONS = ['жёсткая', 'оценочная', 'плановая'] as const

export const REACTION_OPTIONS = [
  'continue_rod',
  'change_mode',
  'hand_to_human',
  'fallback_state',
] as const

export const REACTION_LABELS: Record<string, string> = {
  continue_rod: 'Продолжить в СОЭП',
  change_mode: 'Сменить режим',
  hand_to_human: 'Передать человеку',
  fallback_state: 'Перейти в резервное состояние',
}

export const NUD_TYPE_OPTIONS = [
  'not_provided',
  'unsafe_provided',
  'wrong_timing',
  'stopped_too_soon',
  'none',
] as const

export const NUD_TYPE_LABELS: Record<string, string> = {
  not_provided: 'Не предоставлено управляющее действие',
  unsafe_provided: 'Предоставлено небезопасное действие',
  wrong_timing: 'Неверный момент или порядок',
  stopped_too_soon: 'Слишком раннее прекращение',
  none: 'НУД не выявлено',
}

export const PRIORITY_LABELS: Record<Stage6Priority, string> = {
  high: 'Высокий',
  medium: 'Средний',
  low: 'Низкий',
}

export const MODE_OPTIONS = ['ВЫКЛ', 'НУ', 'КУ', 'ОА'] as const

export const BOUNDARY_CLASS_OPTIONS = ['жёсткая', 'оценочная', 'плановая'] as const

export const MARKOV_TRANSITIONS = ['0->1', '1->0', '1->2', '2->3'] as const

export const TRANSITION_LABELS: Record<string, string> = {
  '0->1': '0 → 1 (норма → СОЭП), λ',
  '1->0': '1 → 0 (СОЭП → норма), μ',
  '1->2': '1 → 2 (СОЭП → СМР), ν',
  '2->3': '2 → 3 (СМР → авария), ξ',
}

export const STAGE6_REVIEW_QUESTION_OPTIONS = [
  'completeness',
  'consistency',
  'failures',
  'detectors',
  'markov',
  'other',
] as const

export const STAGE6_REVIEW_QUESTION_LABELS: Record<string, string> = {
  completeness: 'Полнота событий и покрытие элементов',
  consistency: 'Согласованность СОЭП и монотонность',
  failures: 'Значимые двойные отказы',
  detectors: 'Детекторы и время обнаружения',
  markov: 'Интенсивности и марковская модель',
  other: 'Иное замечание',
}

export const STAGE6_REVIEW_STATUS_OPTIONS = ['open', 'closed'] as const
export const STAGE6_REVIEW_STATUS_LABELS: Record<string, string> = {
  open: 'Открыто',
  closed: 'Закрыто',
}

export const STAGE6_REVIEW_RETURN_STEPS = [
  '6.1',
  '6.2',
  '6.3',
  '6.4',
  '6.5',
  '6.6',
  '6.7',
  '6.8',
  '6.9',
  'other',
] as const

export function computeEventPriority(
  severityS: number,
  occurrenceO: number,
  detectionD: number,
): { rpn: number; priority: Stage6Priority } {
  const rpn = severityS * occurrenceO * detectionD
  let priority: Stage6Priority = 'low'
  if (severityS >= 9 || rpn >= 120) {
    priority = 'high'
  } else if (rpn >= 60) {
    priority = 'medium'
  }
  return { rpn, priority }
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return Number(value).toFixed(digits)
}

export function parseOptionalNumber(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (!text) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}
