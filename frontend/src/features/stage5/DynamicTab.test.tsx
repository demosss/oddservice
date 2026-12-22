import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api')
  return {
    ...actual,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
    },
  }
})

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

import { api } from '@/lib/api'
import { DynamicTab } from '@/features/stage5/DynamicTab'
import type { Stage5Pair, Stage5Summary } from '@/types'

const getMock = api.get as unknown as Mock
const postMock = api.post as unknown as Mock

function makePair(): Stage5Pair {
  return {
    id: 1,
    project_id: 10,
    code: 'П-01',
    function_code: 'ФН-01',
    function_name: 'Удержание на траектории',
    phase_code: 'Ф-01',
    phase_name: 'Фарватер',
    fo_mode: 'КУ',
    correction_code: null,
    is_critical: false,
    priority: 4,
    priority_label: 'Прочие',
    significant_attributes: [],
    normative_condition_codes: [],
    merged_function_codes: [],
    notes: '',
    sort_order: 1,
    criteria: { normative: null, dynamic: null, technical: null, risk: null },
  }
}

function makeSummary(): Stage5Summary {
  return {
    pairs_count: 1,
    normative_count: 0,
    dynamic_count: 0,
    complete_pairs_count: 0,
    priority_counts: { '4': 1 },
    priority_labels: { '4': 'Прочие' },
    criteria: [],
    errors: [],
    dynamic_model: 'quadratic_water',
    dynamic_models: [
      { code: 'quadratic_water', label: 'Квадратичная остановка и полоса движения' },
    ],
    dynamic_defaults: { t_r: 10, delta_s: 100, z: 2, delta_kr: 0, d_dispersal: 0 },
  }
}

function renderTab() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <DynamicTab projectId={10} canEdit initialPairId={1} />
    </QueryClientProvider>,
  )
}

describe('DynamicTab', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
    getMock.mockImplementation((path: string) => {
      if (path.endsWith('/stage5/pairs')) return Promise.resolve([makePair()])
      if (path.endsWith('/stage5/summary')) return Promise.resolve(makeSummary())
      if (path.endsWith('/classifications')) return Promise.resolve([])
      return Promise.resolve(null)
    })
    postMock.mockResolvedValue({
      model_code: 'quadratic_water',
      result: {
        model_code: 'quadratic_water',
        stopping_distance: 0.3698,
        d_required: 143.3698,
        v_max: 37.2281,
        v_w: 4.3,
        lane_width: null,
        beta_drift_deg: null,
        lane_ok: null,
        v_w_ge_v_control_min: null,
        theta_dyn: 37.2281,
        ok: true,
        inputs: {},
        checks: [
          { code: 'range', label: 'Дальность', passed: true, message: 'R = 500 > Δs = 100' },
        ],
      },
    })
  })

  it('рассчитывает и показывает динамический критерий через API', async () => {
    const user = userEvent.setup()
    renderTab()

    const velocity = await screen.findByLabelText(/Скорость относительно среды/)
    const range = screen.getByLabelText(/Дальность R/)
    await user.clear(velocity)
    await user.type(velocity, '4.3')
    await user.clear(range)
    await user.type(range, '500')

    await user.click(screen.getByRole('button', { name: 'Рассчитать' }))

    const result = await screen.findByTestId('dynamic-result')
    expect(result).toBeInTheDocument()
    expect(screen.getByTestId('dynamic-theta')).toHaveTextContent('37.228')
    expect(screen.getByTestId('dynamic-v-max')).toHaveTextContent('37.228')
    expect(screen.getByTestId('dynamic-stopping-distance')).toHaveTextContent('0.370')
    expect(screen.getByText(/Проверки выполнены/)).toBeInTheDocument()

    expect(postMock).toHaveBeenCalledWith(
      '/projects/10/stage5/pairs/1/criteria/dynamic/compute',
      expect.objectContaining({
        model_code: 'quadratic_water',
        inputs: expect.objectContaining({ v: 4.3, R: 500, t_r: 10, delta_s: 100 }),
      }),
    )
  })
})
