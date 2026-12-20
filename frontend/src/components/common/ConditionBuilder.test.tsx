import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ConditionBuilder } from '@/components/common/ConditionBuilder'
import { formatCondition, type ConditionParameter } from '@/lib/conditions'
import type { ConditionExpression } from '@/types'

const parameters: ConditionParameter[] = [
  {
    code: 'C1.visibility_m',
    name: 'Дальность видимости',
    data_type: 'num',
    unit: 'м',
    value_domain: { min: 0, max: 10000 },
  },
  {
    code: 'C1.wind_ms',
    name: 'Скорость ветра',
    data_type: 'num',
    unit: 'м/с',
    value_domain: { min: 0, max: 50 },
  },
]

function Harness({
  initial,
  onValue,
}: {
  initial: ConditionExpression
  onValue?: (value: ConditionExpression) => void
}) {
  const [value, setValue] = useState<ConditionExpression | null>(initial)
  return (
    <ConditionBuilder
      value={value}
      onChange={(next) => {
        setValue(next)
        if (next) onValue?.(next)
      }}
      parameters={parameters}
    />
  )
}

describe('ConditionBuilder', () => {
  it('собирает выражение из двух условий с «И» и показывает читаемый текст', async () => {
    const user = userEvent.setup()
    const onValue = vi.fn()
    const initial: ConditionExpression = {
      type: 'logical',
      op: 'and',
      args: [
        {
          type: 'comparison',
          parameter_code: 'C1.visibility_m',
          operator: '>=',
          value: 500,
        },
      ],
    }
    render(<Harness initial={initial} onValue={onValue} />)

    await user.click(screen.getByRole('button', { name: 'Добавить условие' }))
    const parameterSelects = screen.getAllByLabelText('Параметр')
    const operatorSelects = screen.getAllByLabelText('Оператор')
    const valueInputs = screen.getAllByLabelText('Значение')
    expect(parameterSelects).toHaveLength(2)

    await user.selectOptions(parameterSelects[1], 'C1.wind_ms')
    await user.selectOptions(operatorSelects[1], '<=')
    await user.type(valueInputs[1], '3')

    const expected: ConditionExpression = {
      type: 'logical',
      op: 'and',
      args: [
        {
          type: 'comparison',
          parameter_code: 'C1.visibility_m',
          operator: '>=',
          value: 500,
        },
        {
          type: 'comparison',
          parameter_code: 'C1.wind_ms',
          operator: '<=',
          value: 3,
        },
      ],
    }
    expect(onValue).toHaveBeenLastCalledWith(expected)
    expect(
      screen.getByText('Дальность видимости ≥ 500 И Скорость ветра ≤ 3'),
    ).toBeInTheDocument()
  })

  it('поддерживает отрицание и группу ИЛИ в читаемом виде', () => {
    const expression: ConditionExpression = {
      type: 'logical',
      op: 'or',
      args: [
        {
          type: 'comparison',
          parameter_code: 'C1.visibility_m',
          operator: '<',
          value: 500,
        },
        {
          type: 'not',
          arg: {
            type: 'comparison',
            parameter_code: 'C1.wind_ms',
            operator: '>',
            value: 20,
          },
        },
      ],
    }
    expect(formatCondition(expression, parameters)).toBe(
      'Дальность видимости < 500 ИЛИ НЕ (Скорость ветра > 20)',
    )
  })

  it('добавляет и удаляет отрицание', async () => {
    const user = userEvent.setup()
    const initial: ConditionExpression = {
      type: 'logical',
      op: 'and',
      args: [
        {
          type: 'comparison',
          parameter_code: 'C1.visibility_m',
          operator: '>=',
          value: 500,
        },
      ],
    }
    render(<Harness initial={initial} />)

    await user.click(screen.getByRole('button', { name: 'Добавить отрицание' }))
    expect(screen.getByText('Отрицание (НЕ)')).toBeInTheDocument()
    expect(screen.getAllByLabelText('Параметр')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Удалить элемент 2' }))
    expect(screen.queryByText('Отрицание (НЕ)')).not.toBeInTheDocument()
  })
})
