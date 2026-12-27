import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DatasetMatrix } from './DatasetMatrix'
import type { DatasetRequirement } from './types'

function requirement(overrides: Partial<DatasetRequirement> = {}): DatasetRequirement {
  return {
    id: 1,
    situation_id: 1,
    situation_code: 'day_no_small',
    phase_code: 'Ф-01',
    object_class_id: 1,
    object_class_code: 'person',
    object_class_name: 'Человек',
    base_sotif_class: 'known_hazardous',
    final_sotif_class: 'known_hazardous',
    applied_rules: [],
    p_star: 0.01,
    alpha: 0.05,
    n_min: 368,
    n_train: 736,
    g_min: 37,
    g_train: 74,
    ...overrides,
  }
}

describe('DatasetMatrix', () => {
  it('строит строки ситуаций и столбцы классов', () => {
    const rows = [
      requirement(),
      requirement({ id: 2, object_class_id: 2, object_class_code: 'vessel' }),
      requirement({ id: 3, situation_id: 2, situation_code: 'day_fog_small' }),
      requirement({ id: 4, situation_id: 2, situation_code: 'day_fog_small', object_class_id: 2, object_class_code: 'vessel' }),
    ]
    render(<DatasetMatrix requirements={rows} field="n_min" />)
    expect(screen.getByRole('columnheader', { name: 'person' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'vessel' })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'day_no_small' })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'day_fog_small' })).toBeInTheDocument()
    expect(screen.getAllByText('368')).toHaveLength(4)
    expect(screen.getByRole('rowheader', { name: 'Итого по всем ситуациям' })).toBeInTheDocument()
    expect(screen.getByTestId('dataset-total-n_min-person')).toHaveTextContent('736')
    expect(screen.getByTestId('dataset-total-n_min-vessel')).toHaveTextContent('736')
  })

  it('показывает выбранный показатель сцен и его сумму', () => {
    render(
      <DatasetMatrix
        requirements={[
          requirement(),
          requirement({ id: 2, situation_id: 2, situation_code: 'day_fog_small' }),
        ]}
        field="g_train"
      />,
    )
    expect(screen.getAllByText('74')).toHaveLength(2)
    expect(screen.getByTestId('dataset-total-g_train-person')).toHaveTextContent('148')
    expect(screen.queryByText('368')).not.toBeInTheDocument()
  })
})
