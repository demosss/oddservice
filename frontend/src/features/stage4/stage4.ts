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

export const VIOLATION_LABELS: Record<string, string> = {
  Ф1: 'О1. Клетка отсутствует',
  Ф2: 'О2. Агент или режим не заполнены либо недопустимы',
  Ф3: 'О3. Зависимая функция автономнее используемой',
  Ф4: 'О4. Канал фазы не допускает режим',
  Ф5: 'О5. Нет набора путей для агента при режиме не ВЫКЛ',
  Ф6: 'О6. Режим превышает наибольший режим по норме',
  Ф7: 'О7. Для ОА значимый параметр не контролируется автоматикой',
}

export const DA_OPTIONS = ['DA0', 'DA1', 'DA3'] as const
export const DA_LABELS: Record<string, string> = {
  DA0: 'DA0 – НУ',
  DA1: 'DA1 – КУ',
  DA3: 'DA3 – ОА',
}

export function defaultOmega(f6Mode: string): number {
  if (f6Mode === 'НУ') return 1
  if (f6Mode === 'КУ') return 0.5
  if (f6Mode === 'ОА') return 0.05
  if (f6Mode === 'ВЫКЛ') return 0.1
  return 0
}

export const EXTERNAL_ROLE_LABELS: Record<string, string> = {
  boundary: 'Граница ОЭП',
  degradation_event: 'Событие деградации',
}

export const STAGE4_REVIEW_TYPE_OPTIONS = [
  'completeness',
  'realism',
  'normative',
  'methodology',
  'other',
] as const

export const STAGE4_REVIEW_TYPE_LABELS: Record<string, string> = {
  completeness: 'Полнота информационных потоков',
  realism: 'Реалистичность агентов, режимов и LnRn',
  normative: 'Соответствие нормам',
  methodology: 'Соблюдение методики',
  other: 'Иное замечание',
}

export const STAGE4_REVIEW_STATUS_OPTIONS = ['open', 'closed'] as const
export const STAGE4_REVIEW_STATUS_LABELS: Record<string, string> = {
  open: 'Открыто',
  closed: 'Закрыто',
}

export const STAGE4_REVIEW_RETURN_STEPS = [
  '4.1',
  '4.2',
  '4.3',
  '4.4',
  '4.5',
  '4.6',
  '4.7',
  '4.8',
  '4.9',
  'other',
]

export function isF6Function(name: string, typicalFunction: string, code: string): boolean {
  const normalizedCode = code.trim().toUpperCase()
  if (normalizedCode === 'F6' || normalizedCode === 'Ф6') return true
  const text = `${typicalFunction} ${name}`
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim()
  return (
    text.includes('управление движением') ||
    text.includes('управление полетом') ||
    text.startsWith('удержание') ||
    text.includes(' удержание на ')
  )
}
