import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

import { api } from '@/lib/api'
import { TmrTab } from '@/features/stage7/TmrTab'
import type { Stage7TmrMeasurement, Stage7TmrModel } from '@/types'

const getMock = api.get as unknown as Mock

function makeModel(overrides: Partial<Stage7TmrModel> = {}): Stage7TmrModel {
  return {
    beta0: 3.5,
    beta1: 0.2,
    beta2: 0.1,
    beta3: 0.3,
    sigma: 0.5,
    q: 0.95,
    delta_sec: 90,
    t_per_sec: 60,
    preliminary_mvr_sec: 90,
    q_hard: 0.99,
    ...overrides,
  }
}

function makeMeasurement(overrides: Partial<Stage7TmrMeasurement> = {}): Stage7TmrMeasurement {
  return {
    id: 1,
    project_id: 10,
    factors: { n_vehicles: 2, notification_type: 'только визуальное', parallel_task: false },
    trials: 20,
    median_sec: 60,
    empirical_quantile_sec: 88.2,
    model_mvr_sec: 93,
    model_mvr_raw_sec: 92.07,
    ln_mvr: 4.5225,
    z_q: 1.645,
    x_type: 0,
    x_load: 0,
    accepted_mvr_sec: 89,
    delta_sec: 90,
    preliminary_mvr_sec: 90,
    exceeds_preliminary: false,
    q: 0.95,
    notes: '',
    ...overrides,
  }
}

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <TmrTab projectId={10} canEdit />
    </QueryClientProvider>,
  )
}

describe('TmrTab', () => {
  beforeEach(() => {
    getMock.mockReset()
    getMock.mockImplementation((path: string) => {
      if (path.endsWith('/stage7/tmr/model')) return Promise.resolve(makeModel())
      if (path.endsWith('/stage7/tmr')) return Promise.resolve([makeMeasurement()])
      return Promise.resolve(null)
    })
  })

  it('показывает результат модели МВР из мока и подстановку', async () => {
    renderTab()

    await waitFor(() => expect(screen.getByTestId('tmr-model-mvr-1')).toHaveTextContent('93'))
    expect(screen.getByTestId('tmr-result-model-mvr')).toHaveTextContent('МВР по модели = 93 с')
    expect(screen.getByTestId('tmr-substitution')).toHaveTextContent('ln t = 3.5')
    expect(screen.getByTestId('tmr-substitution')).toHaveTextContent('≈ 93 с')
  })

  it('заполняет форму коэффициентов модели из API', async () => {
    renderTab()

    await waitFor(() => expect(screen.getByLabelText('β0')).toHaveValue('3.5'))
    expect(screen.getByLabelText('σ остатков')).toHaveValue('0.5')
    expect(screen.getByLabelText('q по умолчанию')).toHaveValue('0.95')
  })
})
