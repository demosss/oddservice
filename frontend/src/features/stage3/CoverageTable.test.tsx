import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { CoverageTable } from '@/features/stage3/CoverageTable'
import type { CoverageElement } from '@/types'

const elements: CoverageElement[] = [
  {
    element_id: 1,
    element_code: 'УЗ-01',
    element_kind: 'node',
    kind: 'place',
    type_value: 'порт',
    name: 'Порт отправления',
    phases: ['Ф-01'],
    phases_count: 1,
    status: 'covered',
    status_label: 'Покрыт',
    decision: 'none',
    decision_label: 'Не требуется',
  },
  {
    element_id: 2,
    element_code: 'РБ-01',
    element_kind: 'edge',
    kind: 'section',
    type_value: 'фарватер',
    name: 'РБ-01',
    phases: [],
    phases_count: 0,
    status: 'not_covered',
    status_label: 'Не покрыт',
    decision: 'new_phase',
    decision_label: 'Новая фаза',
  },
  {
    element_id: 3,
    element_code: 'УЗ-02',
    element_kind: 'node',
    kind: 'obstacle',
    type_value: 'шлюз',
    name: 'Шлюз',
    phases: ['Ф-01', 'Ф-02'],
    phases_count: 2,
    status: 'ambiguous',
    status_label: 'Неоднозначен',
    decision: 'priority',
    decision_label: 'Приоритет',
  },
]

describe('CoverageTable', () => {
  it('отображает статусы покрытия, фазы и решения протокола формы 3.9', () => {
    render(<CoverageTable elements={elements} />)

    expect(screen.getByText('Покрыт')).toBeInTheDocument()
    expect(screen.getByText('Не покрыт')).toBeInTheDocument()
    expect(screen.getByText('Неоднозначен')).toBeInTheDocument()

    expect(screen.getByText('Не требуется')).toBeInTheDocument()
    expect(screen.getByText('Новая фаза')).toBeInTheDocument()
    expect(screen.getByText('Приоритет')).toBeInTheDocument()

    expect(screen.getByText('Ф-01')).toBeInTheDocument()
    expect(screen.getByText('Ф-01, Ф-02')).toBeInTheDocument()
    expect(screen.getByText('Порт отправления')).toBeInTheDocument()
    expect(screen.getByText('шлюз')).toBeInTheDocument()
  })

  it('показывает пустое состояние, если элементов графа нет', () => {
    render(<CoverageTable elements={[]} />)

    expect(screen.getByText('Элементы графа не заданы')).toBeInTheDocument()
  })
})
