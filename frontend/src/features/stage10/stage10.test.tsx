import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { Stage10ArgumentNode, Stage10Sensitivity } from '@/types'

import { ArgumentTree } from './ArgumentTab'
import { SensitivityBlock } from './EvidenceTab'

const baseNode: Omit<Stage10ArgumentNode, 'id' | 'code' | 'node_type' | 'node_type_label' | 'level'> = {
  project_id: 1,
  statement: '',
  supported_by: [],
  in_context_of: [],
  aggregation: 'independent',
  aggregation_label: 'Независимые',
  confidence: null,
  confidence_justification: '',
  evidence_class: null,
  evidence_class_label: '',
  evidence_ref: null,
  notes: '',
  updated_at: null,
}

const nodes: Stage10ArgumentNode[] = [
  {
    ...baseNode,
    id: 1,
    code: 'G0',
    node_type: 'goal',
    node_type_label: 'Цель',
    level: 0,
    statement: 'Риск, связанный с некорректными ОЭП и ПУЭ, приемлемо низок',
    supported_by: ['S0'],
    in_context_of: ['C1'],
  },
  {
    ...baseNode,
    id: 2,
    code: 'S0',
    node_type: 'strategy',
    node_type_label: 'Стратегия',
    level: 1,
    statement: 'Стратегия по классам требований',
    supported_by: ['E-01'],
  },
  {
    ...baseNode,
    id: 3,
    code: 'E-01',
    node_type: 'evidence',
    node_type_label: 'Свидетельство',
    level: 2,
    statement: 'Протокол испытаний',
    evidence_class: 'E7',
    evidence_class_label: 'Сценарии',
    confidence: 0.9,
  },
]

describe('ArgumentTree', () => {
  it('отображает типы вершин, связи и уверенность', () => {
    render(<ArgumentTree nodes={nodes} confidences={{ G0: 0.84, S0: 0.84, 'E-01': 0.9 }} />)

    expect(screen.getByTestId('argument-tree')).toBeInTheDocument()
    const g0 = screen.getByTestId('argument-node-G0')
    expect(g0).toHaveTextContent('G0')
    expect(g0).toHaveTextContent('Цель')
    expect(g0).toHaveTextContent('Подкрепляется: S0')
    expect(g0).toHaveTextContent('В контексте: C1')

    const strategy = screen.getByTestId('argument-node-S0')
    expect(strategy).toHaveTextContent('Стратегия')

    const evidence = screen.getByTestId('argument-node-E-01')
    expect(evidence).toHaveTextContent('Свидетельство')
    expect(evidence).toHaveTextContent('E7')

    expect(screen.getByTestId('confidence-G0')).toHaveTextContent('c = 0,84')
    expect(screen.getByTestId('confidence-E-01')).toHaveTextContent('c = 0,9')
  })

  it('показывает сообщение для пустого аргумента', () => {
    render(<ArgumentTree nodes={[]} confidences={{}} />)
    expect(screen.getByText(/Вершины аргумента не заданы/)).toBeInTheDocument()
  })
})

describe('SensitivityBlock', () => {
  const sensitivity: Stage10Sensitivity = {
    base_c_G0: 0.94,
    c_target: 0.8,
    base_meets_target: true,
    uniform_decreases: [
      { decrease: 0.05, c_g0: 0.913 },
      { decrease: 0.1, c_g0: 0.88 },
    ],
    classes: [
      { evidence_class: 'E1', label: 'Процесс управления ОЭП', delta: 0.03, c_g0: 0.91 },
      { evidence_class: 'E2', label: 'Нормы и стандарты', delta: 0.024, c_g0: 0.916 },
      { evidence_class: 'E7', label: 'Сценарии', delta: 0.04, c_g0: 0.9 },
    ],
    most_influential: ['E7', 'E1'],
    max_uniform_decrease: 0.1905,
    confidences: { G0: 0.94 },
  }

  it('показывает равномерные снижения, падение по классам и наиболее влиятельные классы', () => {
    render(<SensitivityBlock sensitivity={sensitivity} />)

    expect(screen.getByTestId('sensitivity-block')).toBeInTheDocument()
    expect(screen.getByTestId('sensitivity-base')).toHaveTextContent('0,94')
    expect(screen.getByTestId('sensitivity-max')).toHaveTextContent('0,191')
    expect(screen.getByTestId('uniform-0.05')).toHaveTextContent('0,913')
    expect(screen.getByTestId('delta-E7')).toHaveTextContent('0,04')
    expect(screen.getByTestId('most-influential')).toHaveTextContent('E7, E1')
  })
})
