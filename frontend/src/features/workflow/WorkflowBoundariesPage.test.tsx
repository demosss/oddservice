import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectDetail } from '@/types'

import { WorkflowBoundariesPage } from './WorkflowBoundariesPage'
import type { WorkflowBoundaryRow, WorkflowBoundaryWorkspace } from './types'

const apiMocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: apiMocks }
})
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const project: ProjectDetail = {
  id: 1,
  name: 'Проект',
  description: '',
  transport_profile_id: 1,
  transport_profile_code: 'sea',
  transport_profile_name: 'Морской транспорт',
  owner_id: 1,
  role: 'owner',
  status: 'active',
  created_at: '2026-01-01T10:00:00',
  updated_at: '2026-01-01T10:00:00',
  terminology_overrides: {},
  settings: {},
  members: [],
}

const emptyCriterion = { value: null, method: null, source: '', inputs: {}, outputs: {}, updated_at: null }
const row: WorkflowBoundaryRow = {
  id: 100,
  pair_id: 10,
  parameter_code: 'v',
  parameter_name: 'Скорость',
  unit: 'м/с',
  condition_operator: '<=',
  rounding_step: 0.05,
  normative: { ...emptyCriterion },
  dynamic: { ...emptyCriterion },
  technical: { ...emptyCriterion },
  risk: { ...emptyCriterion },
  final_value: null,
  determining_criterion: null,
  complete: false,
  notes: '',
}
const workspace: WorkflowBoundaryWorkspace = {
  pairs: [
    {
      id: 10,
      code: 'П-01',
      function_code: 'ФН-01',
      function_name: 'Управление скоростью',
      system_name: 'Система управления',
      phase_code: 'Ф-01',
      phase_name: 'Движение по маршруту',
      is_active: true,
      rows: [row],
    },
  ],
  metrics: { pairs: 1, parameters: 1, complete: 0, stale_pairs: 0 },
  dynamic_models: [{ code: 'quadratic_generic', name: 'Общая модель' }],
  default_dynamic_model: 'quadratic_generic',
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function Layout() {
    return <Outlet context={{ project }} />
  }
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/projects/1/boundaries']}>
        <Routes>
          <Route path="/projects/:projectId" element={<Layout />}>
            <Route path="boundaries" element={<WorkflowBoundariesPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('WorkflowBoundariesPage', () => {
  beforeEach(() => {
    Object.values(apiMocks).forEach((mock) => mock.mockReset())
    apiMocks.get.mockResolvedValue(workspace)
  })

  it('сохраняет ручное значение критерия с основанием', async () => {
    const user = userEvent.setup()
    apiMocks.put.mockResolvedValue({
      ...row,
      normative: { ...emptyCriterion, value: 20, method: 'manual', source: 'Норма 1' },
    })
    renderPage()
    const buttons = await screen.findAllByRole('button', { name: 'Заполнить' })
    await user.click(buttons[0])
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Нормативный критерий')
    await user.type(screen.getByLabelText(/^Граничное значение/), '20')
    await user.type(screen.getByLabelText(/^Основание/), 'Норма 1')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => {
      expect(apiMocks.put).toHaveBeenCalledWith(
        '/projects/1/workflow/boundaries/100/criteria/normative',
        expect.objectContaining({ method: 'manual', value: 20, source: 'Норма 1' }),
      )
    })
  })

  it('показывает итоговую границу и определяющий критерий', async () => {
    apiMocks.get.mockResolvedValue({
      ...workspace,
      metrics: { ...workspace.metrics, complete: 1 },
      pairs: [
        {
          ...workspace.pairs[0],
          rows: [{ ...row, final_value: 15, determining_criterion: 'technical', complete: true }],
        },
      ],
    })
    renderPage()
    expect(await screen.findByText('15', { exact: true })).toBeInTheDocument()
    expect(screen.getByText('k*: Технический', { exact: true })).toBeInTheDocument()
    expect(screen.getByText('Готово', { exact: true })).toBeInTheDocument()
  })
})
