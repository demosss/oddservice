import type { Stage5DynamicResult, Stage5Pair, Stage5Summary } from '@/types'

export const STAGE5_STATUS_LABELS = {
  draft: 'Не начат',
  in_progress: 'В работе',
  approved: 'Утверждён',
} as const

export const MODE_OPTIONS = ['НУ', 'КУ', 'ОА'] as const

export const BOUNDARY_CLASS_OPTIONS = ['жёсткая', 'оценочная', 'плановая'] as const

export const BOUNDARY_CLASS_LABELS: Record<string, string> = {
  жёсткая: 'Жёсткая – выход недопустим, немедленная передача управления',
  оценочная: 'Оценочная – предупреждение и решение человека',
  плановая: 'Плановая – выход известен заранее',
}

export const STRATEGY_OPTIONS = ['I', 'II', 'III', 'IV'] as const

export const STRATEGY_LABELS: Record<string, string> = {
  I: 'I – проектная',
  II: 'II – прогнозная',
  III: 'III – географическая',
  IV: 'IV – измерение',
}

export const STAGE5_REVIEW_QUESTION_OPTIONS = [
  'models',
  'conservatism',
  'provenance',
  'human',
  'timing',
  'failures',
  'other',
] as const

export const STAGE5_REVIEW_QUESTION_LABELS: Record<string, string> = {
  models: 'Реалистичны ли модели движения и восприятия',
  conservatism: 'Консервативны ли частоты и факторы риска',
  provenance: 'Понятно ли происхождение каждой границы',
  human: 'Реалистичны ли события для человека и МВР',
  timing: 'Успеет ли человек и исключён ли дребезг',
  failures: 'Учтены ли отказы и деградация',
  other: 'Иное замечание',
}

export const STAGE5_REVIEW_STATUS_OPTIONS = ['open', 'closed'] as const
export const STAGE5_REVIEW_STATUS_LABELS: Record<string, string> = {
  open: 'Открыто',
  closed: 'Закрыто',
}

export const STAGE5_REVIEW_RETURN_STEPS = [
  '5.1',
  '5.2',
  '5.3',
  '5.4',
  '5.5',
  '5.6',
  '5.7',
  '5.8',
  '5.9',
  '5.10',
  'other',
] as const

export const MODE_LABELS: Record<string, string> = {
  НУ: 'НУ – непосредственное управление человеком',
  КУ: 'КУ – контроль с участием человека',
  ОА: 'ОА – автоматический режим',
  ВЫКЛ: 'ВЫКЛ – функция отключена',
}

export const PRIORITY_LABELS: Record<number, string> = {
  1: 'ОА',
  2: 'Критичная функция',
  3: 'Исправленная клетка ФО₀',
  4: 'Прочие',
  5: 'НУ',
}

export const QUADRATIC_MODELS = ['quadratic_water', 'quadratic_generic']

export const MODEL_LABELS: Record<string, string> = {
  quadratic_water: 'Квадратичная остановка и полоса движения',
  deceleration_rail: 'Постоянное замедление (железная дорога)',
  deceleration_road: 'Постоянное замедление (автомобиль)',
  deceleration_generic: 'Постоянное замедление (общий случай)',
  quadratic_generic: 'Квадратичная остановка (общий случай)',
}

export const FORMULA_HINTS: Record<string, string[]> = {
  quadratic_water: [
    'S = k_sψ · v²',
    'D_треб = v · t_r + k_sψ · v² + Δs',
    'v_max(R) = (−t_r + sqrt(t_r² + 4·k_sψ·(R − Δs))) / (2·k_sψ) при R > Δs',
    'βд = arcsin(u⊥ / v_w), w = B_s + L · sin(βд)',
    'Одно ТС: w + 2·z·σ + 2·δ_кр ≤ B. Расхождение: 2·(w + z·σ + δ_кр) + d_расх ≤ B',
  ],
  deceleration_rail: [
    'S = v² / (2·a)',
    'D_треб = v · t_r + v² / (2·a) + Δs',
    'v_max(R) = a · (−t_r + sqrt(t_r² + 2·(R − Δs)/a)) при R > Δs',
  ],
  deceleration_road: [
    'S = v² / (2·a)',
    'D_треб = v · t_r + v² / (2·a) + Δs',
    'v_max(R) = a · (−t_r + sqrt(t_r² + 2·(R − Δs)/a)) при R > Δs',
  ],
  deceleration_generic: [
    'S = v² / (2·a)',
    'D_треб = v · t_r + v² / (2·a) + Δs',
    'v_max(R) = a · (−t_r + sqrt(t_r² + 2·(R − Δs)/a)) при R > Δs',
  ],
  quadratic_generic: [
    'S = k_sψ · v²',
    'D_треб = v · t_r + k_sψ · v² + Δs',
    'v_max(R) = (−t_r + sqrt(t_r² + 4·k_sψ·(R − Δs))) / (2·k_sψ) при R > Δs',
  ],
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

export function buildDynamicInputs(form: Record<string, string>, modelCode: string): Record<string, unknown> {
  const numericKeys = [
    'v',
    't_r',
    'delta_s',
    'R',
    'u',
    'u_perp',
    'width_limit',
    'width_vehicle',
    'length_vehicle',
    'z',
    'sigma',
    'delta_kr',
    'd_dispersal',
    'v_control_min',
  ]
  const inputs: Record<string, unknown> = { mode: form.mode || 'single' }
  for (const key of numericKeys) {
    const value = parseOptionalNumber(form[key] ?? '')
    if (value !== null) inputs[key] = value
  }
  const coefficientKey = QUADRATIC_MODELS.includes(modelCode) ? 'k_speed' : 'deceleration'
  const coefficient = parseOptionalNumber(form[coefficientKey] ?? '')
  if (coefficient !== null) inputs[coefficientKey] = coefficient
  return inputs
}

export function defaultDynamicForm(
  pair: Stage5Pair | null,
  summary: Stage5Summary | undefined,
): Record<string, string> {
  const defaults = summary?.dynamic_defaults ?? {}
  const savedInputs =
    (pair?.criteria.dynamic?.inputs?.inputs as Record<string, unknown> | undefined) ?? {}
  const savedModel =
    (pair?.criteria.dynamic?.inputs?.model_code as string | undefined) ?? summary?.dynamic_model ?? ''
  const pick = (key: string, fallback: string): string => {
    const saved = savedInputs[key]
    if (saved !== undefined && saved !== null && saved !== '') return String(saved)
    const fromDefaults = defaults[key]
    if (fromDefaults !== undefined && fromDefaults !== null && fromDefaults !== '') {
      return String(fromDefaults)
    }
    return fallback
  }
  return {
    model_code: savedModel,
    v: pick('v', ''),
    t_r: pick('t_r', '10'),
    delta_s: pick('delta_s', '100'),
    R: pick('R', ''),
    k_speed: pick('k_speed', '0.02'),
    deceleration: pick('deceleration', '1'),
    u: pick('u', '0'),
    u_perp: pick('u_perp', '0'),
    width_limit: pick('width_limit', ''),
    width_vehicle: pick('width_vehicle', ''),
    length_vehicle: pick('length_vehicle', ''),
    z: pick('z', '2'),
    sigma: pick('sigma', '0'),
    delta_kr: pick('delta_kr', '0'),
    d_dispersal: pick('d_dispersal', '0'),
    v_control_min: pick('v_control_min', ''),
    mode: typeof savedInputs.mode === 'string' ? savedInputs.mode : 'single',
  }
}

export function summarizeDynamicResult(result: Stage5DynamicResult | null | undefined): string {
  if (!result) return 'Результат не рассчитан'
  if (result.ok) return 'Проверки выполнены'
  const failed = result.checks.filter((item) => item.passed === false)
  return failed.length
    ? `Есть замечания: ${failed.map((item) => item.label).join(', ')}`
    : 'Есть замечания'
}
