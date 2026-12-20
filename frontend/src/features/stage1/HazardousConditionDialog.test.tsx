import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { HazardousConditionDialog } from '@/features/stage1/HazardousConditionDialog'
import type { Parameter } from '@/types'

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: apiMocks }
})

function makeParameter(id: number, code: string, name: string): Parameter {
  return {
    id,
    classification_id: 10,
    code,
    layer_code: 'C1',
    level: 1,
    parent_id: 100,
    name,
    transport_scope: [],
    data_type: 'num',
    unit: 'м',
    value_domain: { min: 0, max: 1000 },
    assignment_method: 'restrictive',
    typical_functions: null,
    definition: null,
    is_calculated: false,
    calc_formula: null,
    calc_inputs: [],
    empirical_source: null,
    relative_error: null,
    influence_functions: null,
    measurement: {},
    origin_stage: '1',
    origin_ref: null,
    is_significant: false,
    significance_score: null,
    created_at: '2026-01-01T10:00:00',
    updated_at: '2026-01-01T10:00:00',
  }
}

const parameters = [
  makeParameter(1, 'C1.visibility_m', 'Дальность видимости'),
  makeParameter(2, 'C1.wind_ms', 'Скорость ветра'),
]

function renderDialog(onOpenChange = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <HazardousConditionDialog
        open
        onOpenChange={onOpenChange}
        classificationId={10}
        parameters={parameters}
      />
    </QueryClientProvider>,
  )
}

describe('HazardousConditionDialog', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
    apiMocks.post.mockReset()
    apiMocks.patch.mockReset()
    apiMocks.delete.mockReset()
    apiMocks.post.mockResolvedValue({ id: 1 })
  })

  it('добавляет и удаляет условие опасного сочетания', async () => {
    const user = userEvent.setup()
    renderDialog()

    expect(screen.getByLabelText('Параметр условия 1')).toBeInTheDocument()
    expect(screen.queryByLabelText('Параметр условия 2')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Добавить условие' }))
    expect(screen.getByLabelText('Параметр условия 2')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Удалить условие 2' }))
    expect(screen.queryByLabelText('Параметр условия 2')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Параметр условия 1')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Удалить условие 1' }))
    expect(screen.queryByLabelText('Параметр условия 1')).not.toBeInTheDocument()
    expect(screen.getByText('Условия не добавлены. Нажмите «Добавить условие».')).toBeInTheDocument()
  })

  it('сохраняет опасное сочетание с условиями, ограничением и механизмом', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    await user.type(screen.getByLabelText('Значение условия 1'), '500')
    await user.type(screen.getByLabelText(/^Ограничение/), 'Ограничить скорость до 5 узлов')
    await user.type(screen.getByLabelText(/^Обоснование \(механизм\)/), 'Рост времени реакции')
    await user.type(screen.getByLabelText('Источник'), 'Опрос судоводителей')
    await user.click(screen.getByRole('button', { name: 'Сохранить сочетание' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith(
        '/classifications/10/hazardous-conditions',
        expect.objectContaining({
          conditions: [
            { parameter_code: 'C1.visibility_m', operator: '≥', value: 500 },
          ],
          constraint_text: 'Ограничить скорость до 5 узлов',
          mechanism: 'Рост времени реакции',
          justification: '',
          source: 'Опрос судоводителей',
        }),
      ),
    )
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('поддерживает оператор in со списком значений и показывает ошибки валидации', async () => {
    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByRole('button', { name: 'Сохранить сочетание' }))
    expect(await screen.findByText('Условие 1: укажите значение')).toBeInTheDocument()
    expect(screen.getByText('Укажите ограничение опасного сочетания')).toBeInTheDocument()
    expect(screen.getByText('Укажите обоснование (механизм) опасного сочетания')).toBeInTheDocument()
    expect(apiMocks.post).not.toHaveBeenCalled()

    await user.selectOptions(screen.getByLabelText('Оператор условия 1'), 'in')
    await user.type(screen.getByLabelText('Значение условия 1'), '1, 2, лёд')
    await user.type(screen.getByLabelText(/^Ограничение/), 'Запретить ОА')
    await user.type(screen.getByLabelText(/^Обоснование \(механизм\)/), 'Механизм опасности')
    await user.click(screen.getByRole('button', { name: 'Сохранить сочетание' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith(
        '/classifications/10/hazardous-conditions',
        expect.objectContaining({
          conditions: [
            { parameter_code: 'C1.visibility_m', operator: 'in', value: [1, 2, 'лёд'] },
          ],
        }),
      ),
    )
  })
})
