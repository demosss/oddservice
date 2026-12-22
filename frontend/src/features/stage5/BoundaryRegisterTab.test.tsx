import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { BoundaryRegisterTable } from '@/features/stage5/BoundaryRegisterTab'
import type { Stage5BoundaryRegisterEntry } from '@/types'

function makeEntry(
  overrides: Partial<Stage5BoundaryRegisterEntry> = {},
): Stage5BoundaryRegisterEntry {
  return {
    id: 1,
    pair_id: 1,
    attribute_code: 'C1.visibility_m',
    condition_operator: '>=',
    theta_star: 50,
    k_star: 'technical',
    boundary_class: 'оценочная',
    buffer_beta: 19,
    theta_pred: 69,
    hysteresis_h: 2,
    theta_return: 52,
    strategy: 'I, IV',
    control_method: 'Датчик скорости',
    measure: '',
    observability_ok: true,
    traceability: {
      norm: 'НО-001',
      calculation: 'Технический критерий',
      classification_version: '1.0.0',
      sigma_a: 1,
    },
    unit: 'м/с',
    notes: '',
    updated_at: null,
    hysteresis_min: 2,
    hysteresis_ok: true,
    ...overrides,
  }
}

describe('BoundaryRegisterTable', () => {
  it('показывает проверку гистерезиса h ≥ 2σ', () => {
    render(
      <BoundaryRegisterTable
        entries={[
          makeEntry({ id: 1, hysteresis_h: 2, hysteresis_min: 2, hysteresis_ok: true }),
          makeEntry({
            id: 2,
            attribute_code: 'C1.depth',
            hysteresis_h: 1,
            hysteresis_min: 4,
            hysteresis_ok: false,
            traceability: { norm: '', calculation: '', classification_version: '1.0.0', sigma_a: 2 },
          }),
        ]}
      />,
    )

    expect(screen.getByTestId('hysteresis-check-1')).toHaveTextContent('выполнено')
    expect(screen.getByTestId('hysteresis-check-2')).toHaveTextContent('не выполнено')
    expect(screen.getByTestId('hysteresis-check-2')).toHaveTextContent('h = 1.00')
    expect(screen.getByTestId('hysteresis-check-2')).toHaveTextContent('2σ = 4.00')
    expect(screen.getByTestId('register-strategy-1')).toHaveTextContent('I, IV')
    expect(screen.getByTestId('register-beta-1')).toHaveTextContent('19.000')
    expect(screen.getByText(/НО-001/)).toBeInTheDocument()
  })

  it('предупреждает о необеспеченной наблюдаемости', () => {
    render(
      <BoundaryRegisterTable
        entries={[
          makeEntry({
            id: 5,
            observability_ok: false,
            measure: 'Суррогатный параметр по прогнозу',
          }),
        ]}
      />,
    )

    const observability = screen.getByTestId('register-observability-5')
    expect(observability).toHaveTextContent('Наблюдаемость не обеспечена')
    expect(observability).toHaveTextContent('Суррогатный параметр по прогнозу')
  })
})
