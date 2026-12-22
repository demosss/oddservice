import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { FoMatrixCell } from '@/features/stage4/FoMatrixCell'
import type { FoCell } from '@/types'

function makeCell(overrides: Partial<FoCell> = {}): FoCell {
  return {
    id: 1,
    project_id: 10,
    function_code: 'ФН-01',
    phase_code: 'Ф-01',
    agent: 'A',
    agent_label: 'Автоматика',
    mode: 'КУ',
    backup_agent: '',
    max_norm_mode: null,
    violation_code: null,
    violation_label: null,
    correction: '',
    lnrn: '',
    da: null,
    da_label: null,
    notes: '',
    is_stale: false,
    codes: [],
    messages: [],
    ...overrides,
  }
}

describe('FoMatrixCell', () => {
  it('подсвечивает нарушение и показывает код', () => {
    const cell = makeCell({
      codes: ['Ф3'],
      messages: ['Функция ФН-01 в режиме ОА автономнее используемой функции ФН-00'],
    })
    render(
      <FoMatrixCell cell={cell} functionCode="ФН-01" phaseCode="Ф-01" canEdit />,
    )
    const container = screen.getByTestId('fo-cell-ФН-01-Ф-01')
    expect(container.className).toContain('border-destructive')
    expect(screen.getByLabelText('Нарушение Ф3')).toBeInTheDocument()
    expect(
      screen.getByText('Функция ФН-01 в режиме ОА автономнее используемой функции ФН-00'),
    ).toBeInTheDocument()
  })

  it('не показывает нарушение для корректной клетки', () => {
    const cell = makeCell({ lnrn: 'L0R2', da: 'DA1', max_norm_mode: 'КУ' })
    render(
      <FoMatrixCell cell={cell} functionCode="ФН-01" phaseCode="Ф-01" canEdit={false} />,
    )
    const container = screen.getByTestId('fo-cell-ФН-01-Ф-01')
    expect(container.className).not.toContain('border-destructive')
    expect(screen.queryByLabelText(/Нарушение/)).not.toBeInTheDocument()
    expect(screen.getByText('L0R2')).toBeInTheDocument()
    expect(screen.getByText('DA1')).toBeInTheDocument()
  })

  it('показывает отсутствие клетки как нарушение Ф1', () => {
    render(
      <FoMatrixCell cell={null} functionCode="ФН-01" phaseCode="Ф-01" canEdit />,
    )
    expect(screen.getByText('Нет клетки')).toBeInTheDocument()
    expect(screen.getByText('Ф1')).toBeInTheDocument()
  })
})
