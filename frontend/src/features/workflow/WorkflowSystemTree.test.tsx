import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { WorkflowSystemTree } from './WorkflowSystemTree'
import type { WorkflowFunction, WorkflowSystem } from './types'

const systems: WorkflowSystem[] = [
  { id: 1, project_id: 1, parent_id: null, code: 'ЭЛ-01', name: 'Система управления', kind: 'system', notes: '' },
  { id: 2, project_id: 1, parent_id: 1, code: 'ЭЛ-02', name: 'Навигационная подсистема', kind: 'subsystem', notes: '' },
]

function func(id: number, systemId: number, name: string): WorkflowFunction {
  return {
    id,
    project_id: 1,
    system_id: systemId,
    system_name: '',
    code: `ФН-0${id}`,
    name,
    tasks: '',
    phase_codes: ['Ф-01'],
    parameter_codes: ['v'],
    sort_order: id,
    notes: '',
  }
}

describe('WorkflowSystemTree', () => {
  it('вкладывает подсистему и её функции в родительскую систему', () => {
    render(
      <WorkflowSystemTree
        systems={systems}
        functions={[func(1, 1, 'Управление движением'), func(2, 2, 'Определение положения')]}
        canEdit
        onEditSystem={vi.fn()}
        onDeleteSystem={vi.fn()}
        onEditFunction={vi.fn()}
        onDeleteFunction={vi.fn()}
      />,
    )
    const parent = screen.getByTestId('system-node-1')
    const child = within(parent).getByTestId('system-node-2')
    expect(within(parent).getByText('Управление движением')).toBeInTheDocument()
    expect(within(child).getByText('Навигационная подсистема')).toBeInTheDocument()
    expect(within(child).getByText('Определение положения')).toBeInTheDocument()
    expect(within(parent).getByText('Подсистемы: 1')).toBeInTheDocument()
  })

  it('показывает функцию без системы отдельно', () => {
    const orphan = { ...func(3, 999, 'Неразмещённая функция'), system_id: null }
    render(
      <WorkflowSystemTree
        systems={[]}
        functions={[orphan]}
        canEdit={false}
        onEditSystem={vi.fn()}
        onDeleteSystem={vi.fn()}
        onEditFunction={vi.fn()}
        onDeleteFunction={vi.fn()}
      />,
    )
    expect(screen.getByText('Функции без системы')).toBeInTheDocument()
    expect(screen.getByText('Неразмещённая функция')).toBeInTheDocument()
  })
})
