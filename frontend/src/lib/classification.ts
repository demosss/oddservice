import type { Parameter } from '@/types'

export const CLASSIFICATION_STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик',
  published: 'Опубликована',
  archived: 'Архив',
}

export const DATA_TYPE_LABELS: Record<string, string> = {
  bool: 'Логический (bool)',
  cat: 'Категориальный (cat)',
  ord: 'Упорядоченный (ord)',
  num: 'Числовой (num)',
  layer: 'Слой (layer)',
}

export const DATA_TYPE_SHORT_LABELS: Record<string, string> = {
  bool: 'bool',
  cat: 'cat',
  ord: 'ord',
  num: 'num',
  layer: 'layer',
}

export const ASSIGNMENT_METHOD_LABELS: Record<string, string> = {
  restrictive: 'Запретительный (restrictive)',
  permissive: 'Разрешительный (permissive)',
}

export const ASSIGNMENT_METHOD_SHORT_LABELS: Record<string, string> = {
  restrictive: 'Запретительный',
  permissive: 'Разрешительный',
}

export const LEVEL_LABELS: Record<number, string> = {
  0: 'Слой',
  1: 'УД 1',
  2: 'УД 2',
}

export const CHANGE_KIND_LABELS: Record<string, string> = {
  initial: 'Первая публикация',
  major: 'Старшая версия',
  minor: 'Средняя версия',
  patch: 'Редакционное изменение',
  none: 'Без изменений',
}

export function formatValueDomain(parameter: Parameter): string {
  const domain = parameter.value_domain ?? {}
  if (parameter.data_type === 'num') {
    const min = domain.min
    const max = domain.max
    if (min === undefined && max === undefined) return '–'
    const left = domain.include_min === false ? '(' : '['
    const right = domain.include_max === false ? ')' : ']'
    const step = domain.step !== undefined ? `, шаг ${domain.step}` : ''
    return `${left}${min ?? ''}; ${max ?? ''}${right}${step}`
  }
  if (parameter.data_type === 'cat' || parameter.data_type === 'ord') {
    const options = domain.options ?? []
    return options.length > 0 ? options.join(', ') : '–'
  }
  if (parameter.data_type === 'bool') return '0 / 1'
  return '–'
}

export function formatTransportScope(scope: string[] | null | undefined): string {
  if (!scope || scope.length === 0) return 'Все'
  return scope.join(', ')
}

export const ORIGIN_STAGE_LABELS: Record<string, string> = {
  '1': 'Этап 1',
  '2': 'Норматив (этап 2)',
  '3': 'Этап 3',
  '4': 'Этап 4',
  '5.normative': 'Нормативный критерий',
  '5.dynamic': 'Динамический критерий',
  '5.technical': 'Технический критерий',
  '5.risk': 'Риск-ориентированный критерий',
  '9': 'Этап 9',
  '10': 'Этап 10',
  manual: 'Вручную',
}

export const ORIGIN_STAGE_OPTIONS: { value: string; label: string }[] = Object.entries(
  ORIGIN_STAGE_LABELS,
).map(([value, label]) => ({ value, label }))

export function originLabel(originStage: string | null | undefined): string | null {
  if (!originStage) return null
  return ORIGIN_STAGE_LABELS[originStage] ?? `Этап ${originStage}`
}

export function stageLabel(stage: string): string {
  return ORIGIN_STAGE_LABELS[stage] ?? `Этап ${stage}`
}

export const FEEDBACK_STATUS_LABELS: Record<string, string> = {
  open: 'Открыта',
  closed: 'Закрыта',
}

export const DIFF_FIELD_LABELS: Record<string, string> = {
  name: 'Название',
  data_type: 'Тип',
  unit: 'Единица измерения',
  value_domain: 'Область значений',
  assignment_method: 'Способ задания',
  level: 'Уровень',
  parent_code: 'Родитель',
  definition: 'Определение',
  is_calculated: 'Расчётный параметр',
  calc_formula: 'Формула',
  calc_inputs: 'Входные параметры',
  transport_scope: 'Вид транспорта',
  is_significant: 'Значимый параметр',
}

export interface ParameterNode {
  parameter: Parameter
  children: ParameterNode[]
}

function byCode(a: Parameter, b: Parameter): number {
  return a.code.localeCompare(b.code)
}

export function buildParameterTree(parameters: Parameter[]): ParameterNode[] {
  const childrenByParent = new Map<number, Parameter[]>()
  for (const parameter of parameters) {
    if (parameter.parent_id !== null) {
      const list = childrenByParent.get(parameter.parent_id) ?? []
      list.push(parameter)
      childrenByParent.set(parameter.parent_id, list)
    }
  }
  const used = new Set<number>()
  const layers = parameters.filter((item) => item.level === 0).sort(byCode)

  const makeNode = (parameter: Parameter, depth: number): ParameterNode => {
    used.add(parameter.id)
    const children: ParameterNode[] = []
    if (depth < 2) {
      const direct = [...(childrenByParent.get(parameter.id) ?? [])].sort(byCode)
      for (const child of direct) {
        if (used.has(child.id)) continue
        children.push(makeNode(child, depth + 1))
      }
      if (parameter.level === 0) {
        const attached = parameters
          .filter(
            (item) =>
              item.level === 1 &&
              item.parent_id === null &&
              item.layer_code === parameter.code &&
              !used.has(item.id),
          )
          .sort(byCode)
        for (const child of attached) {
          children.push(makeNode(child, 1))
        }
      }
    }
    return { parameter, children }
  }

  const roots: ParameterNode[] = []
  for (const layer of layers) {
    roots.push(makeNode(layer, 0))
  }
  const remaining = parameters
    .filter((item) => !used.has(item.id))
    .sort((a, b) => a.level - b.level || byCode(a, b))
  for (const item of remaining) {
    if (used.has(item.id)) continue
    roots.push(makeNode(item, Math.min(item.level, 2)))
  }
  return roots
}

export function originOptions(parameters: Parameter[]): { value: string; label: string }[] {
  const values = new Set<string>()
  for (const parameter of parameters) {
    if (parameter.origin_stage) values.add(parameter.origin_stage)
  }
  return Array.from(values)
    .sort((a, b) => a.localeCompare(b))
    .map((value) => ({ value, label: originLabel(value) ?? value }))
}
