import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { FinalBoundaryTable } from '@/features/stage5/FinalBoundaryTab'
import type { Stage5BoundaryAttribute } from '@/types'

function makeAttribute(overrides: Partial<Stage5BoundaryAttribute> = {}): Stage5BoundaryAttribute {
  return {
    id: 1,
    pair_id: 1,
    attribute_code: 'C1.depth',
    condition_operator: '>=',
    unit: 'м',
    theta_norm: 10,
    theta_dynamic: 37.2281,
    theta_technical: 50,
    theta_risk: 39.213,
    theta_final: 50,
    theta_oa: 51,
    k_star: 'technical',
    rounding_step: 0.05,
    sources: [
      { criterion: 'normative', label: 'Нормативный критерий', value: 10, source_ref: 'НО-001', parameter_code: null, operator: '>=', updated_at: null },
      { criterion: 'technical', label: 'Технический критерий', value: 50, source_ref: 'датчики', parameter_code: 'v', operator: '>=', updated_at: null },
    ],
    oa_condition: { operator: '>=', thresholds: [], value: 51, nested: true },
    steps: [],
    notes: '',
    updated_at: null,
    ...overrides,
  }
}

describe('FinalBoundaryTable', () => {
  it('подсвечивает определяющий критерий k* и выводит θ*', () => {
    render(<FinalBoundaryTable attributes={[makeAttribute()]} problems={[]} />)

    const highlighted = screen.getByTestId('kstar-technical')
    expect(highlighted).toHaveTextContent('k*')
    expect(highlighted.parentElement).toHaveClass('bg-primary/10')
    expect(screen.getByTestId('final-k-star')).toHaveTextContent('технический')
    expect(screen.getByTestId('final-theta')).toHaveTextContent('50.000')
    expect(screen.getByTestId('final-theta-oa')).toHaveTextContent('51.000')
    expect(screen.getByText(/НО-001/)).toBeInTheDocument()
  })

  it('показывает предупреждения о неполных критериях и нарушении вложенности ОА', () => {
    render(
      <FinalBoundaryTable
        attributes={[makeAttribute({ k_star: 'normative' })]}
        problems={[
          'Не заполнен критерий «Риск-ориентированный критерий»',
          'Условие ОА не вложено в ОЭП: θ_ОА = 49 < θ* = 50',
        ]}
      />,
    )

    const alert = screen.getByTestId('final-problems')
    expect(alert).toHaveTextContent('Не заполнен критерий')
    expect(alert).toHaveTextContent('не вложено в ОЭП')
    expect(screen.getByTestId('kstar-normative')).toHaveTextContent('k*')
    expect(screen.queryByTestId('kstar-technical')).not.toBeInTheDocument()
  })
})
