import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { CodingSummary } from '@/features/stage2/CodingSummary'
import type { CodingSummary as CodingSummaryData } from '@/types'

const baseSummary: CodingSummaryData = {
  sample_size: 10,
  requirements_total: 10,
  sample_required: 40,
  category_counts: { 'А': 3, 'Б': 4, 'В': 2, 'Г': 1 },
  category_sample_min: 5,
  meets_size: false,
  meets_category_min: false,
  meets_sample: false,
  cohen_kappa_min: 0.7,
  kappa: 0.714285714,
  observed_agreement: 0.8,
  expected_agreement: 0.3,
  meets_kappa: true,
  decision_code: 'accepted',
  decision: 'Кодирование принято',
  recommendations: [{ pair: ['А', 'В'], label: 'А–В', disagreements: 2 }],
  matrix: {
    labels: ['А', 'Б', 'В', 'Г'],
    counts: [
      [3, 0, 1, 0],
      [0, 2, 0, 0],
      [1, 0, 2, 0],
      [0, 0, 0, 1],
    ],
    row_totals: [4, 2, 3, 1],
    column_totals: [4, 2, 3, 1],
    total: 10,
  },
}

describe('CodingSummary', () => {
  it('показывает κ, порог, решение и рекомендации по парам категорий', () => {
    render(<CodingSummary summary={baseSummary} />)

    expect(screen.getAllByText('κ = 0.714').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('10 из 40')).toBeInTheDocument()
    expect(screen.getByText('Порог достигнут')).toBeInTheDocument()
    expect(screen.getByText('Кодирование принято')).toBeInTheDocument()
    expect(screen.getByText('А–В')).toBeInTheDocument()
    expect(screen.getByText(/расхождений 2/)).toBeInTheDocument()
    expect(screen.getByText(/P₀ = 0.800/)).toBeInTheDocument()
  })

  it('показывает повторное кодирование при недостаточном κ', () => {
    render(
      <CodingSummary
        summary={{
          ...baseSummary,
          kappa: 0.333,
          observed_agreement: 0.5,
          expected_agreement: 0.25,
          meets_kappa: false,
          decision_code: 'repeat',
          decision: 'Повторите кодирование после уточнения правил',
          recommendations: [],
        }}
      />,
    )

    expect(screen.getByText('Порог не достигнут')).toBeInTheDocument()
    expect(screen.getByText('Повторите кодирование после уточнения правил')).toBeInTheDocument()
    expect(screen.getByText('Повторить кодирование')).toBeInTheDocument()
    expect(screen.getByText('Расхождений между кодировщиками нет.')).toBeInTheDocument()
    expect(screen.getByText(/не выполнен/)).toBeInTheDocument()
  })
})
