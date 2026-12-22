import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PathSetCheckPanel } from '@/features/stage4/PathSetCheckPanel'
import type { PathSetCheckResult } from '@/types'

describe('PathSetCheckPanel', () => {
  it('выводит нарушение проверки 4.2а для критичной функции', () => {
    const result: PathSetCheckResult = {
      critical_count: 1,
      ok: false,
      violations: [
        {
          function_code: 'ФН-01',
          function_name: 'Удержание на траектории',
          kind: 'low_redundancy',
          message: 'Критичная функция ФН-01 «Удержание на траектории» имеет r = 1 и не имеет способа компенсации',
          redundancy: 1,
        },
      ],
    }
    render(<PathSetCheckPanel result={result} />)

    expect(screen.getByText('Проверка 4.2а критичных функций')).toBeInTheDocument()
    expect(screen.getByText('Нарушение проверки 4.2а: ФН-01')).toBeInTheDocument()
    expect(screen.getByText(/имеет r = 1 и не имеет способа компенсации/)).toBeInTheDocument()
  })

  it('показывает успешный результат, если нарушений нет', () => {
    render(
      <PathSetCheckPanel
        result={{ critical_count: 2, ok: true, violations: [] }}
      />,
    )

    expect(screen.getByText(/Проверка пройдена: критичных функций 2, нарушений нет/)).toBeInTheDocument()
  })

  it('сообщает об отсутствии критичных функций', () => {
    render(
      <PathSetCheckPanel
        result={{ critical_count: 0, ok: true, violations: [] }}
      />,
    )

    expect(screen.getByText(/Критичные функции не отмечены/)).toBeInTheDocument()
  })
})
