export const STAGE7_STATUS_LABELS = {
  draft: 'Не начат',
  in_progress: 'В работе',
  approved: 'Утверждён',
} as const

export const AUTOMATON_STATES = ['НУ', 'КУ', 'ОА', 'ОАЗ', 'ПУ', 'СМР', 'АСт'] as const

export const MODE_AREA_OPTIONS = ['ooa', 'oep_non_ooa', 'outside_oep'] as const

export const MODE_AREA_LABELS: Record<string, string> = {
  ooa: 'ООА',
  oep_non_ooa: 'ОЭП вне ООА',
  outside_oep: 'Вне ОЭП',
}

export const AGENT_OPTIONS = ['A', 'R', 'L', 'E'] as const

export const SYSTEM_MODE_OPTIONS = ['ВЫКЛ', 'НУ', 'КУ', 'ОА'] as const

export const LEVEL_OPTIONS = ['mrc', 'emergency'] as const

export const LEVEL_LABELS: Record<string, string> = {
  mrc: 'СМР',
  emergency: 'АСт',
}

export const TIMER_OPTIONS = ['', 'x', 'hold'] as const

export const TIMER_LABELS: Record<string, string> = {
  '': 'Без таймера',
  x: 'x – время от запроса',
  hold: 'hold – удержание СМР',
}

export const NOTIFICATION_OPTIONS = [
  'только визуальное',
  'звуковое+визуальное',
] as const

export const STAGE7_PROPERTIES = [
  { code: 'У1', text: 'Полнота: для каждой ситуации и нужной функции заданы агент и режим' },
  { code: 'У2', text: 'Однозначность: у ситуации ровно один режим' },
  { code: 'У3', text: 'Вне ПУЭ и при каждом событии есть применимое достижимое резервное состояние' },
  { code: 'У4', text: 'Во всех состояниях ОА КСР > МВР + Δ, нет негарантированных переходов' },
  { code: 'У5', text: 'Нет тупиков: из любого состояния достижимы НУ или резервное состояние' },
] as const

export const FORMAL_PROPERTY_CODES = ['У5', 'С1', 'С2', 'С3', 'С4', 'С5', 'С6'] as const

export interface RequestPointCalculation {
  dReq: number
  reactionDistance: number
  maneuverDistance: number
  transferDistance: number
  mvrPlusDelta: number
  satisfied: boolean | null
  transferOk: boolean | null
  formula: string
  substitution: string
}

export function computeRequestPoint(
  v: number,
  mvr: number,
  delta: number,
  tPer: number,
  dRs: number,
  ksr: number | null = null,
): RequestPointCalculation {
  const mvrPlusDelta = mvr + delta
  const reactionDistance = v * mvrPlusDelta
  const transferDistance = v * tPer
  const maneuverDistance = Math.max(transferDistance, dRs)
  const dReq = reactionDistance + maneuverDistance
  const satisfied = ksr === null ? null : ksr > mvrPlusDelta + 1e-9
  const transferOk = ksr === null ? null : ksr >= mvr + tPer - 1e-9
  const substitution = `d_req = ${v}·(${mvr} + ${delta}) + max(${v}·${tPer}; ${dRs}) = ${reactionDistance} + ${maneuverDistance} = ${dReq} м`
  return {
    dReq,
    reactionDistance,
    maneuverDistance,
    transferDistance,
    mvrPlusDelta,
    satisfied,
    transferOk,
    formula: 'd_req = v·(МВР + Δ) + max(v·t_пер; d_рс); условие КСР > МВР + Δ',
    substitution,
  }
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return Number(value).toFixed(digits)
}

export function formatWhole(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)))
}

export function parseOptionalNumber(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (!text) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

export function parseRequiredNumber(raw: string, fallback = 0): number {
  const parsed = parseOptionalNumber(raw)
  return parsed === null ? fallback : parsed
}

export function buildTmrSubstitution(
  model: { beta0: number; beta1: number; beta2: number; beta3: number; sigma: number },
  measurement: {
    factors: { n_vehicles: number | null }
    x_type: number
    x_load: number
    z_q: number | null
    ln_mvr: number | null
    model_mvr_raw_sec: number | null
    model_mvr_sec: number | null
  },
): string {
  const n = measurement.factors.n_vehicles ?? 1
  const zq = measurement.z_q ?? 0
  const ln = formatNumber(measurement.ln_mvr, 4)
  return `ln t = ${model.beta0} + ${model.beta1}·(${n} − 1) + ${model.beta2}·${measurement.x_type} + ${model.beta3}·${measurement.x_load} + ${zq}·${model.sigma} = ${ln}; МВР = exp(${ln}) = ${formatNumber(measurement.model_mvr_raw_sec, 2)} с ≈ ${formatWhole(measurement.model_mvr_sec)} с`
}

// ---------------------------------------------------------------------------
// Шаги 7.7–7.10. Карта ОЭП, доля ОА, требования, экспертиза
// ---------------------------------------------------------------------------

export const MAP_MODES = ['ОА', 'КУ', 'НУ', 'РС', '×'] as const

export const MAP_MODE_LABELS: Record<string, string> = {
  ОА: 'ОА – ограниченная автономность',
  КУ: 'КУ – косвенное управление',
  НУ: 'НУ – непосредственное управление',
  РС: 'РС – резервное состояние',
  '×': '× – вне ОЭП (режим ВЫКЛ)',
}

export const MAP_MODE_COLORS: Record<string, string> = {
  ОА: '#16a34a',
  КУ: '#2563eb',
  НУ: '#9ca3af',
  РС: '#dc2626',
  '×': '#374151',
}

export const MAP_MODE_COLOR_NAMES: Record<string, string> = {
  ОА: 'зелёный',
  КУ: 'синий',
  НУ: 'серый',
  РС: 'красный',
  '×': 'тёмно-серый',
}

export function mapModeColor(mode: string): string {
  return MAP_MODE_COLORS[mode] ?? '#d4d4d8'
}

export const K_STAR_OPTIONS = ['normative', 'technical', 'dynamic', 'risk'] as const

export const K_STAR_LABELS: Record<string, string> = {
  normative: 'Нормативный',
  technical: 'Технический',
  dynamic: 'Динамический',
  risk: 'Риск-ориентированный',
}

export const ADDRESSEE_OPTIONS = ['3', '4', '5', '10', 'external'] as const

export const ADDRESSEE_LABELS: Record<string, string> = {
  '3': 'Этап 3 (фазы и участки)',
  '4': 'Этап 4 (ФО₀)',
  '5': 'Этап 5 (границы)',
  '10': 'Этап 10 (регулятор)',
  external: 'Внешний адресат (владелец инфраструктуры, эксплуатант)',
}

export const MEASURE_STATUS_OPTIONS = ['proposed', 'accepted', 'rejected'] as const

export const MEASURE_STATUS_LABELS: Record<string, string> = {
  proposed: 'Предложена',
  accepted: 'Принята',
  rejected: 'Отклонена',
}

export const REQUIREMENT_GROUPS = ['control_center', 'hmi', 'communication'] as const

export const REQUIREMENT_GROUP_LABELS: Record<string, string> = {
  control_center: 'Центр управления',
  hmi: 'ЧМИ',
  communication: 'Связь',
}

export const COMM_LEVELS = [1, 2, 3] as const

export const COMM_LEVEL_LABELS: Record<number, string> = {
  1: 'Уровень 1 – номинальное качество связи',
  2: 'Уровень 2 – деградация связи',
  3: 'Уровень 3 – потеря связи',
}

export const STAGE7_REVIEW_QUESTION_OPTIONS = [
  'mode_practice',
  'tmr_experiment',
  'fallback_safe',
  'handover',
  'map_realistic',
  'requirements_feasible',
  'other',
] as const

export const STAGE7_REVIEW_QUESTION_LABELS: Record<string, string> = {
  mode_practice: 'Соответствие режима системы практике эксплуатации',
  tmr_experiment: 'Представительность условий эксперимента МВР',
  fallback_safe: 'Достижимость и безопасность резервных состояний',
  handover: 'Понятность передачи управления и успеваемость оператора',
  map_realistic: 'Реалистичность карты и частота смен режимов',
  requirements_feasible: 'Выполнимость требований центра управления и связи',
  other: 'Иное замечание',
}

export const STAGE7_REVIEW_RETURN_STEPS = [
  '7.1',
  '7.2',
  '7.3',
  '7.4',
  '7.5',
  '7.6',
  '7.7',
  '7.8',
  '7.9',
  '7.10',
  'other',
] as const

export const STAGE7_REVIEW_STATUS_OPTIONS = ['open', 'closed'] as const

export const STAGE7_REVIEW_STATUS_LABELS: Record<string, string> = {
  open: 'Открыто',
  closed: 'Закрыто',
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–'
  return `${(value * 100).toFixed(digits).replace('.', ',')} %`
}

export interface MapRowCondition {
  mode: string
  vLim: number | null
}

export interface MapRow {
  start: number
  end: number
  phase: string
  node: string | null
  requestPoint: number | null
  conditions: Record<string, MapRowCondition | null>
}

interface MapCellLike {
  start_pos: number
  end_pos: number
  phase_code: string
  node_code: string | null
  mode: string
  v_lim: number | null
  request_point: number | null
}

/**
 * Сводит ячейки разных расчётных условий в строки формы 7.7: границы строк – объединение
 * границ ячеек всех условий, режим и скорость берутся по ячейке, покрывающей строку.
 */
export function mergeMapRows(
  cellsByCondition: Record<string, MapCellLike[]>,
  conditionKeys: string[],
): MapRow[] {
  const eps = 1e-6
  const points = new Set<number>()
  for (const key of conditionKeys) {
    for (const cell of cellsByCondition[key] ?? []) {
      points.add(Number(cell.start_pos.toFixed(6)))
      points.add(Number(cell.end_pos.toFixed(6)))
    }
  }
  const sorted = [...points].sort((a, b) => a - b)
  const rows: MapRow[] = []
  for (let index = 0; index + 1 < sorted.length; index += 1) {
    const start = sorted[index]
    const end = sorted[index + 1]
    if (end - start <= eps) continue
    const middle = (start + end) / 2
    const conditions: Record<string, MapRowCondition | null> = {}
    let phase = ''
    let node: string | null = null
    let requestPoint: number | null = null
    for (const key of conditionKeys) {
      const cell = (cellsByCondition[key] ?? []).find(
        (item) => item.start_pos <= middle && middle < item.end_pos,
      )
      conditions[key] = cell ? { mode: cell.mode, vLim: cell.v_lim } : null
      if (!cell) continue
      if (!phase) phase = cell.phase_code
      if (!node && cell.node_code) node = cell.node_code
      if (
        cell.request_point !== null &&
        cell.request_point >= start - eps &&
        cell.request_point < end - eps &&
        (requestPoint === null || cell.request_point < requestPoint)
      ) {
        requestPoint = cell.request_point
      }
    }
    rows.push({ start, end, phase, node, requestPoint, conditions })
  }
  return rows
}
