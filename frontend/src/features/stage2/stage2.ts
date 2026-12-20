import type {
  BoundaryClass,
  DocumentAnalysisStatus,
  GapDecision,
  GapStatus,
  RequirementCategory,
  RequirementProcessingResult,
  RequirementType,
  StakeholderClass,
  StageProgressStatus,
  StatementKind,
} from '@/types'

export const ANALYSIS_STATUS_LABELS: Record<DocumentAnalysisStatus, string> = {
  not_started: 'Анализ не проводился',
  pending: 'В очереди на анализ',
  running: 'Анализ выполняется',
  completed: 'Анализ завершён',
  failed: 'Ошибка анализа',
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 Б'
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}

export interface CategoryOption {
  value: RequirementCategory
  label: string
  description: string
}

export const REQUIREMENT_CATEGORY_OPTIONS: CategoryOption[] = [
  {
    value: 'А',
    label: 'А',
    description: 'Препятствует автономной эксплуатации (потенциальный нормативный пробел).',
  },
  { value: 'Б', label: 'Б', description: 'Применяется без препятствия.' },
  { value: 'В', label: 'В', description: 'Требует интерпретации для автоматики.' },
  {
    value: 'Г',
    label: 'Г',
    description: 'Не применяется. Обязательно формальное основание неприменимости.',
  },
]

export const REQUIREMENT_CATEGORIES: RequirementCategory[] = ['А', 'Б', 'В', 'Г']

export const REQUIREMENT_TYPE_LABELS: Record<RequirementType, string> = {
  condition: 'Условие',
  function: 'Функция',
  organization: 'Организация',
}

export const REQUIREMENT_TYPE_DESCRIPTIONS: Record<RequirementType, string> = {
  condition: 'Ограничивает условия эксплуатации.',
  function: 'Обязательное действие автоматики или человека.',
  organization: 'Присутствие, квалификация, процедуры, документы, ответственность.',
}

export const REQUIREMENT_TYPE_OPTIONS: RequirementType[] = [
  'condition',
  'function',
  'organization',
]

export const PROCESSING_RESULT_LABELS: Record<RequirementProcessingResult, string> = {
  new: 'Не обработано',
  statement_created: 'Утверждение создано',
  no_constraint: 'Ограничений не порождает',
  parameter_added: 'Параметр добавлен',
  function_created: 'Функция создана',
  organization_created: 'Организационное требование',
}

export const PROCESSING_RESULT_OPTIONS: RequirementProcessingResult[] = [
  'new',
  'statement_created',
  'no_constraint',
  'parameter_added',
  'function_created',
  'organization_created',
]

export const STAGE2_STATUS_LABELS: Record<StageProgressStatus, string> = {
  draft: 'Не начат',
  in_progress: 'В работе',
  approved: 'Утверждён',
}

export const BOUNDARY_CLASS_LABELS: Record<BoundaryClass, string> = {
  жёсткая: 'Жёсткая',
  оценочная: 'Оценочная',
  плановая: 'Плановая',
}

export const BOUNDARY_CLASS_OPTIONS: BoundaryClass[] = [
  'жёсткая',
  'оценочная',
  'плановая',
]

export const BOUNDARY_CLASS_HINTS: Record<BoundaryClass, string> = {
  жёсткая: 'Выход за границу недопустим.',
  оценочная: 'Предупреждение и решение человека.',
  плановая: 'Выход из области известен заранее.',
}

export const STATEMENT_KIND_LABELS: Record<StatementKind, string> = {
  accepting: 'Принимающее',
  rejecting: 'Отвергающее',
}

export const STATEMENT_KIND_OPTIONS: StatementKind[] = ['accepting', 'rejecting']

export const GAP_DECISION_LABELS: Record<GapDecision, string> = {
  replacement: 'Эквивалентная замена',
  mode_restriction: 'Ограничение режима',
  exclusion_from_tod: 'Исключение из ЦОЭ',
  assumption: 'Допущение до изменения нормы',
}

export const GAP_DECISION_OPTIONS: GapDecision[] = [
  'replacement',
  'mode_restriction',
  'exclusion_from_tod',
  'assumption',
]

export const GAP_DECISION_HINTS: Record<GapDecision, string> = {
  replacement: 'Цель нормы достигается техническим или организационным средством.',
  mode_restriction: 'Препятствие снимается участием человека в части условий.',
  exclusion_from_tod: 'Условия применения требования исключаются из ЦОЭ.',
  assumption: 'Допущение до изменения нормы требует согласования с регулятором.',
}

export const GAP_STATUS_LABELS: Record<GapStatus, string> = {
  open: 'Открыт',
  closed: 'Закрыт',
}

export const GAP_STATUS_OPTIONS: GapStatus[] = ['open', 'closed']

export const STAKEHOLDER_CLASS_LABELS: Record<StakeholderClass, string> = {
  key: 'Ключевая',
  significant: 'Значимая',
  background: 'Фоновая',
}

export const STAKEHOLDER_VIEW_OPTIONS = [
  'Карточка ОЭП',
  'Карта ОЭП',
  'Трассировочная матрица',
  'Конфигурация монитора',
  'Отчёт по метрикам',
  'Машиночитаемая спецификация',
  'Аргумент безопасности',
]

export function stakeholderClassFromScores(
  power: number,
  legitimacy: number,
  urgency: number,
): { significance: number; stakeholderClass: StakeholderClass; expressed: number } {
  const expressed = [power, legitimacy, urgency].filter((score) => score >= 2).length
  const stakeholderClass: StakeholderClass =
    expressed === 3 ? 'key' : expressed === 2 ? 'significant' : 'background'
  return {
    significance: (power + legitimacy + urgency) / 9,
    stakeholderClass,
    expressed,
  }
}

export const ALLOWED_MODE_OPTIONS: { value: string; label: string }[] = [
  { value: 'НУ', label: 'НУ – непосредственное управление' },
  { value: 'КУ', label: 'КУ – косвенное управление' },
  { value: 'ОА', label: 'ОА – ограниченная автономность' },
  { value: 'ПА', label: 'ПА – полная автономность' },
]

export const HIERARCHY_LEVEL_LABELS: Record<number, string> = {
  1: 'Международные конвенции и кодексы',
  2: 'Федеральные законы и кодексы',
  3: 'Правила эксплуатации, утверждённые органом власти',
  4: 'Правила классификационных обществ',
  5: 'Местные правила',
  6: 'Акты об экспериментальных правовых режимах',
}

export const HIERARCHY_LEVELS = [1, 2, 3, 4, 5, 6]

export const DECISION_LABELS: Record<string, string> = {
  accepted: 'Принято',
  clarify_pair: 'Уточнить правило по паре категорий',
  clarify_rules: 'Уточнить правила по основным расхождениям',
  repeat: 'Повторить кодирование',
}

export function parseCandidateAttributes(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function formatScore(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return value.toFixed(digits)
}

export function formatShare(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return `${(value * 100).toFixed(digits)} %`
}
