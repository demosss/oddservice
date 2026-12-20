import type { ProjectRole } from '@/types'

export const ROLE_LABELS: Record<ProjectRole, string> = {
  owner: 'Владелец',
  manager: 'Руководитель',
  analyst: 'Аналитик',
  expert: 'Эксперт',
  reviewer: 'Рецензент',
  viewer: 'Наблюдатель',
}

export const ASSIGNABLE_ROLES = ['manager', 'analyst', 'expert', 'reviewer', 'viewer'] as const

export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number]

export const DEFAULT_TERMS: Record<string, string> = {
  transport_kind: 'вид транспорта',
  trip: 'миссия',
  phase: 'фаза миссии',
  vehicle: 'транспортное средство',
  operator: 'оператор',
  control_center: 'центр управления',
  crew: 'персонал',
  route: 'маршрут',
  route_section: 'участок маршрута',
  route_node: 'узел маршрута',
  fallback_state: 'резервное состояние',
  mrc: 'состояние минимального риска',
  emergency_state: 'аварийное состояние',
}

export const TERM_KEYS = Object.keys(DEFAULT_TERMS)

export const TERM_LABELS: Record<string, string> = {
  transport_kind: 'Вид транспорта',
  trip: 'Единица эксплуатации',
  phase: 'Фаза эксплуатации',
  vehicle: 'Транспортное средство',
  operator: 'Оператор',
  control_center: 'Удалённый центр управления',
  crew: 'Персонал',
  route: 'Маршрут',
  route_section: 'Участок маршрута',
  route_node: 'Узел маршрута',
  fallback_state: 'Резервное состояние',
  mrc: 'Состояние минимального риска',
  emergency_state: 'Аварийное состояние',
}

export function getTerms(
  overrides: Record<string, string> | undefined,
  profileTerms: Record<string, string> | undefined,
): Record<string, string> {
  return { ...DEFAULT_TERMS, ...(profileTerms ?? {}), ...(overrides ?? {}) }
}

export function term(terms: Record<string, string>, key: string): string {
  return terms[key] ?? DEFAULT_TERMS[key] ?? key
}
