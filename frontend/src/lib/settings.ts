export const SETTING_LABELS: Record<string, string> = {
  expert_significance_threshold: 'Порог значимости экспертов',
  kendall_w_min: 'Минимальный коэффициент конкордации W Кендалла',
  p_value_max: 'Максимальное p-значение',
  cohen_kappa_min: 'Минимальный коэффициент κ Коэна',
  exposure_coverage_target: 'Целевое покрытие экспозиции',
  confidence_level: 'Доверительная вероятность',
  argument_confidence_target: 'Целевая уверенность аргумента',
  hysteresis_sigma_multiplier: 'Множитель гистерезиса, σ',
  monitor_tick_seconds: 'Шаг мониторинга, с',
  boundary_buffer_hysteresis_sigma: 'Гистерезис буфера границы, σ',
  preliminary_tmr_remote_seconds: 'Предварительное МВР удалённого оператора, с',
  preliminary_tmr_onboard_seconds: 'Предварительное МВР оператора на борту, с',
  time_margin_delta_seconds: 'Запас времени Δ, с',
  transfer_time_seconds: 'Время передачи управления, с',
  exposure_years_min: 'Минимальная экспозиция, лет',
  experts_min: 'Минимальное число экспертов',
  checklists_min: 'Минимальное число контрольных списков',
  kappa_min: 'Минимальный κ согласованности',
  completeness_target: 'Целевая полнота',
  coverage_pairs_target: 'Целевое покрытие пар',
  unseen_probability_max: 'Максимальная вероятность ненаблюдённого события',
  sufficiency_episodes_min: 'Минимальное число эпизодов достаточности',
  safety_confidence_target: 'Целевая уверенность в безопасности',
  l_max_nu_sec: 'Предельная задержка l₉₅ для НУ из центра, с',
  l_max_ku_sec: 'Предельная задержка l₉₅ для КУ с надзором центра, с',
  b_min_mbps: 'Минимальная пропускная способность b, Мбит/с',
  eta_min: 'Минимальная доступность η',
  workload_limit_w_star: 'Допустимая средняя нагрузка оператора W*',
  simultaneous_probability_max: 'Допустимая вероятность одновременных запросов P*',
}

export function settingLabel(key: string): string {
  return SETTING_LABELS[key] ?? key
}

export function formatSettingValue(value: unknown): string {
  if (value === null || value === undefined) return '–'
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет'
  return String(value)
}
