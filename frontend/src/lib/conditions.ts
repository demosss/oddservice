import type {
  ConditionExpression,
  ConditionOperator,
  ValueDomain,
} from '@/types'

export interface ConditionParameter {
  code: string
  name: string
  data_type: string
  unit?: string | null
  value_domain?: ValueDomain
}

export const CONDITION_OPERATORS: { value: ConditionOperator; label: string }[] = [
  { value: '>=', label: '≥' },
  { value: '<=', label: '≤' },
  { value: '>', label: '>' },
  { value: '<', label: '<' },
  { value: '=', label: '=' },
  { value: '!=', label: '≠' },
  { value: 'in', label: 'входит в список' },
  { value: 'not_in', label: 'не входит в список' },
]

const OPERATOR_LABELS: Record<ConditionOperator, string> = {
  '>=': '≥',
  '<=': '≤',
  '>': '>',
  '<': '<',
  '=': '=',
  '!=': '≠',
  in: 'входит в',
  not_in: 'не входит в',
}

export function defaultComparison(parameters: ConditionParameter[]): ConditionExpression {
  return {
    type: 'comparison',
    parameter_code: parameters[0]?.code ?? '',
    operator: '>=',
    value: '',
  }
}

function parameterLabel(code: string, parameters: ConditionParameter[]): string {
  const parameter = parameters.find((item) => item.code === code)
  if (!parameter) return code || 'параметр не выбран'
  return parameter.name || parameter.code
}

function formatValue(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => formatValue(item)).join(', ')
  if (typeof value === 'boolean') return value ? 'истина' : 'ложь'
  if (value === null || value === undefined || value === '') return '…'
  return String(value)
}

export function formatCondition(
  expression: ConditionExpression | null | undefined,
  parameters: ConditionParameter[],
): string {
  if (!expression) return 'Условие не задано'
  if (expression.type === 'comparison') {
    const label = parameterLabel(expression.parameter_code, parameters)
    return `${label} ${OPERATOR_LABELS[expression.operator] ?? expression.operator} ${formatValue(expression.value)}`
  }
  if (expression.type === 'truthy') {
    return `${parameterLabel(expression.parameter_code, parameters)} = истина`
  }
  if (expression.type === 'not') {
    return `НЕ (${formatCondition(expression.arg, parameters)})`
  }
  const joiner = expression.op === 'and' ? ' И ' : ' ИЛИ '
  if (expression.args.length === 0) return '(пустая группа)'
  return expression.args
    .map((arg) => {
      const text = formatCondition(arg, parameters)
      if (arg.type === 'logical' && arg.op !== expression.op) return `(${text})`
      return text
    })
    .join(joiner)
}

export function isConditionComplete(
  expression: ConditionExpression | null | undefined,
): boolean {
  if (!expression) return false
  if (expression.type === 'comparison') {
    if (!expression.parameter_code) return false
    if (expression.operator === 'in' || expression.operator === 'not_in') {
      return Array.isArray(expression.value) && expression.value.length > 0
    }
    if (expression.value === null || expression.value === undefined || expression.value === '') {
      return false
    }
    return true
  }
  if (expression.type === 'truthy') return Boolean(expression.parameter_code)
  if (expression.type === 'not') return isConditionComplete(expression.arg)
  return expression.args.length > 0 && expression.args.every((arg) => isConditionComplete(arg))
}
