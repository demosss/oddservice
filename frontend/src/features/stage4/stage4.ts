import type {
  ControlMethod,
  ExecutorValue,
  Stage4Agent,
  Stage4FunctionMode,
  Stage4LinkKind,
  StageProgressStatus,
} from '@/types'

export const STAGE4_STATUS_LABELS: Record<StageProgressStatus, string> = {
  draft: 'Не начат',
  in_progress: 'В работе',
  approved: 'Утверждён',
}

export const IMPLEMENTATION_STAGE_KEYS = ['obtain', 'analyze', 'decide', 'execute'] as const

export const IMPLEMENTATION_STAGE_LABELS: Record<(typeof IMPLEMENTATION_STAGE_KEYS)[number], string> = {
  obtain: 'Получение данных',
  analyze: 'Анализ',
  decide: 'Решение',
  execute: 'Исполнение',
}

export const EXECUTOR_OPTIONS: ExecutorValue[] = ['Ч', 'Совм.', 'А']

export const EXECUTOR_LABELS: Record<ExecutorValue, string> = {
  Ч: 'Ч – человек',
  'Совм.': 'Совм. – совместно',
  А: 'А – автоматика',
}

export const AGENT_OPTIONS: Stage4Agent[] = ['A', 'R', 'L', 'E']

export const AGENT_LABELS: Record<Stage4Agent, string> = {
  A: 'Автоматика',
  R: 'Удалённый оператор',
  L: 'Оператор на борту',
  E: 'Внешняя служба',
}

export const FUNCTION_MODE_OPTIONS: Stage4FunctionMode[] = ['ВЫКЛ', 'НУ', 'КУ', 'ОА']

export const LINK_KIND_LABELS: Record<Stage4LinkKind, string> = {
  control: 'Управляющее воздействие',
  feedback: 'Обратная связь',
  organizational: 'Организационная',
}

export const LINK_KIND_OPTIONS: Stage4LinkKind[] = ['control', 'feedback', 'organizational']

export const CONTROL_METHOD_OPTIONS: ControlMethod[] = [
  'измерение',
  'прогноз',
  'суррогат',
  'запрет',
]

export const CONTROL_METHOD_LABELS: Record<ControlMethod, string> = {
  измерение: 'Измерение',
  прогноз: 'Прогноз',
  суррогат: 'Суррогат',
  запрет: 'Запрет',
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return Number(value).toFixed(digits)
}

export function formatOptionalNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return String(value)
}

export function parseOptionalNumber(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (!text) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}
