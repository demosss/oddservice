import { Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import {
  CONDITION_OPERATORS,
  defaultComparison,
  formatCondition,
  type ConditionParameter,
} from '@/lib/conditions'
import type {
  ConditionExpression,
  ConditionOperator,
  LogicalOperator,
} from '@/types'

function parseScalarInput(raw: string, parameter: ConditionParameter | undefined): unknown {
  const text = raw.trim()
  if (!text) return ''
  if (parameter?.data_type === 'bool') {
    if (text === 'true' || text === 'истина') return true
    if (text === 'false' || text === 'ложь') return false
    return text
  }
  if (parameter?.data_type === 'num' || !parameter) {
    const numberValue = Number(text.replace(',', '.'))
    if (!Number.isNaN(numberValue)) return numberValue
  }
  return text
}

function parseListInput(raw: string, parameter: ConditionParameter | undefined): unknown[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => parseScalarInput(item, parameter))
}

function valueToInput(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ')
  if (typeof value === 'boolean') return value ? 'истина' : 'ложь'
  if (value === null || value === undefined) return ''
  return String(value)
}

interface ConditionBuilderProps {
  value: ConditionExpression | null
  onChange: (value: ConditionExpression | null) => void
  parameters: ConditionParameter[]
  disabled?: boolean
}

export function ConditionBuilder({
  value,
  onChange,
  parameters,
  disabled = false,
}: ConditionBuilderProps) {
  if (!value) {
    return (
      <div className="space-y-2 rounded-md border border-dashed p-3">
        <p className="text-sm text-muted-foreground">Условие не задано.</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() =>
            onChange({
              type: 'logical',
              op: 'and',
              args: [defaultComparison(parameters)],
            })
          }
        >
          <Plus className="h-4 w-4" />
          Добавить условие
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <NodeEditor
        node={value}
        onChange={(next) => onChange(next)}
        parameters={parameters}
        disabled={disabled}
      />
      <div className="rounded-md bg-muted/40 px-3 py-2 text-sm">
        <span className="text-muted-foreground">Читаемый вид: </span>
        <span className="font-medium">{formatCondition(value, parameters)}</span>
      </div>
    </div>
  )
}

interface NodeEditorProps {
  node: ConditionExpression
  onChange: (node: ConditionExpression) => void
  parameters: ConditionParameter[]
  disabled: boolean
}

function NodeEditor({ node, onChange, parameters, disabled }: NodeEditorProps) {
  if (node.type === 'comparison') {
    return (
      <ComparisonEditor
        node={node}
        onChange={onChange}
        parameters={parameters}
        disabled={disabled}
      />
    )
  }
  if (node.type === 'truthy') {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border p-2">
        <span className="text-xs font-medium text-muted-foreground">Булево значение</span>
        <Select
          aria-label="Параметр"
          value={node.parameter_code}
          disabled={disabled}
          onChange={(event) =>
            onChange({ type: 'truthy', parameter_code: event.target.value })
          }
        >
          <option value="">– выберите параметр –</option>
          {parameters
            .filter((parameter) => parameter.data_type === 'bool')
            .map((parameter) => (
              <option key={parameter.code} value={parameter.code}>
                {parameter.code} – {parameter.name}
              </option>
            ))}
        </Select>
        <span className="text-sm">= истина</span>
      </div>
    )
  }
  if (node.type === 'not') {
    return (
      <div className="space-y-2 rounded-md border border-dashed p-2">
        <p className="text-xs font-medium text-muted-foreground">Отрицание (НЕ)</p>
        <NodeEditor
          node={node.arg}
          onChange={(arg) => onChange({ type: 'not', arg })}
          parameters={parameters}
          disabled={disabled}
        />
      </div>
    )
  }
  return (
    <GroupEditor node={node} onChange={onChange} parameters={parameters} disabled={disabled} />
  )
}

interface ComparisonEditorProps {
  node: Extract<ConditionExpression, { type: 'comparison' }>
  onChange: (node: ConditionExpression) => void
  parameters: ConditionParameter[]
  disabled: boolean
}

function ComparisonEditor({ node, onChange, parameters, disabled }: ComparisonEditorProps) {
  const parameter = parameters.find((item) => item.code === node.parameter_code)
  const isList = node.operator === 'in' || node.operator === 'not_in'
  const options = Array.isArray(parameter?.value_domain?.options)
    ? (parameter?.value_domain?.options as string[])
    : []
  const useSelect =
    !isList &&
    (parameter?.data_type === 'bool' ||
      ((parameter?.data_type === 'cat' || parameter?.data_type === 'ord') &&
        options.length > 0))

  const changeParameter = (code: string) => {
    const nextParameter = parameters.find((item) => item.code === code)
    const nextValue =
      isList || nextParameter?.data_type === 'num' ? '' : nextParameter?.data_type === 'bool' ? true : ''
    onChange({ ...node, parameter_code: code, value: nextValue })
  }

  const changeOperator = (operator: ConditionOperator) => {
    const nextIsList = operator === 'in' || operator === 'not_in'
    let nextValue = node.value
    if (nextIsList && !Array.isArray(node.value)) {
      nextValue = node.value === '' || node.value === null || node.value === undefined ? [] : [node.value]
    } else if (!nextIsList && Array.isArray(node.value)) {
      nextValue = ''
    }
    onChange({ ...node, operator, value: nextValue })
  }

  return (
    <div className="grid gap-2 rounded-md border p-2 md:grid-cols-[1.4fr_0.9fr_1.2fr]">
      <Select
        aria-label="Параметр"
        value={node.parameter_code}
        disabled={disabled}
        onChange={(event) => changeParameter(event.target.value)}
      >
        <option value="">– выберите параметр –</option>
        {parameters.map((item) => (
          <option key={item.code} value={item.code}>
            {item.code} – {item.name}
          </option>
        ))}
      </Select>
      <Select
        aria-label="Оператор"
        value={node.operator}
        disabled={disabled}
        onChange={(event) => changeOperator(event.target.value as ConditionOperator)}
      >
        {CONDITION_OPERATORS.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </Select>
      {useSelect ? (
        <Select
          aria-label="Значение"
          value={typeof node.value === 'boolean' || typeof node.value === 'string' ? String(node.value) : ''}
          disabled={disabled}
          onChange={(event) => {
            const raw = event.target.value
            if (parameter?.data_type === 'bool') {
              onChange({ ...node, value: raw === 'true' })
            } else {
              onChange({ ...node, value: raw })
            }
          }}
        >
          {parameter?.data_type === 'bool' ? (
            <>
              <option value="true">истина</option>
              <option value="false">ложь</option>
            </>
          ) : (
            <>
              <option value="">– выберите значение –</option>
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </>
          )}
        </Select>
      ) : (
        <Input
          aria-label="Значение"
          value={valueToInput(node.value)}
          disabled={disabled}
          placeholder={isList ? 'значения через запятую' : 'значение'}
          onChange={(event) => {
            const raw = event.target.value
            if (isList) {
              onChange({ ...node, value: parseListInput(raw, parameter) })
              return
            }
            if (parameter?.data_type === 'bool') {
              onChange({ ...node, value: raw === 'истина' || raw === 'true' })
              return
            }
            if (raw === '') {
              onChange({ ...node, value: '' })
              return
            }
            const numberValue = Number(raw.replace(',', '.'))
            if (parameter?.data_type === 'num' && !Number.isNaN(numberValue)) {
              onChange({ ...node, value: numberValue })
            } else {
              onChange({ ...node, value: raw })
            }
          }}
        />
      )}
    </div>
  )
}

interface GroupEditorProps {
  node: Extract<ConditionExpression, { type: 'logical' }>
  onChange: (node: ConditionExpression) => void
  parameters: ConditionParameter[]
  disabled: boolean
}

function GroupEditor({ node, onChange, parameters, disabled }: GroupEditorProps) {
  const updateArg = (index: number, next: ConditionExpression) => {
    const args = node.args.map((arg, position) => (position === index ? next : arg))
    onChange({ ...node, args })
  }

  const removeArg = (index: number) => {
    onChange({ ...node, args: node.args.filter((_, position) => position !== index) })
  }

  const addArg = (arg: ConditionExpression) => {
    onChange({ ...node, args: [...node.args, arg] })
  }

  return (
    <div className="space-y-2 rounded-md border p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Группа условий</span>
        <Select
          aria-label="Логическая операция"
          className="w-auto"
          value={node.op}
          disabled={disabled}
          onChange={(event) =>
            onChange({ ...node, op: event.target.value as LogicalOperator })
          }
        >
          <option value="and">И</option>
          <option value="or">ИЛИ</option>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => addArg(defaultComparison(parameters))}
        >
          <Plus className="h-4 w-4" />
          Добавить условие
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => addArg({ type: 'logical', op: 'and', args: [defaultComparison(parameters)] })}
        >
          <Plus className="h-4 w-4" />
          Добавить группу
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() =>
            addArg({
              type: 'not',
              arg: defaultComparison(parameters),
            })
          }
        >
          <Plus className="h-4 w-4" />
          Добавить отрицание
        </Button>
      </div>
      {node.args.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-3 text-sm text-muted-foreground">
          В группе нет условий. Нажмите «Добавить условие».
        </p>
      ) : (
        <div className="space-y-2">
          {node.args.map((arg, index) => (
            <div key={index} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <NodeEditor
                  node={arg}
                  onChange={(next) => updateArg(index, next)}
                  parameters={parameters}
                  disabled={disabled}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Удалить элемент ${index + 1}`}
                disabled={disabled}
                onClick={() => removeArg(index)}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
