import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

import { api } from '@/lib/api'
import { MonitorDialog, MonitorTab } from '@/features/stage8/MonitorTab'
import type { Stage8MonitorConfig, Stage8Specification } from '@/types'

const getMock = api.get as unknown as Mock

const SPEC = {
  id: 5,
  project_id: 10,
  version: '1.0.0',
  ontology_version: '1.0.0',
  status: 'published',
  status_label: 'Опубликована',
  assignment_method: 'restrictive',
  assignment_method_label: 'Запретительный',
  change_kind: 'patch',
  change_kind_label: 'Младший',
  change_note: '',
  version_rule: '',
  created_by_id: 1,
  created_by_name: 'Администратор',
  approved_by_id: 1,
  approved_by_name: 'Администратор',
  created_at: null,
  updated_at: null,
  published_at: null,
  statements_count: 0,
  checks_run: true,
  checks_passed: true,
  checks_current: true,
  statements: [],
} as Stage8Specification

function monitorRow(overrides: Partial<Stage8MonitorConfig> = {}): Stage8MonitorConfig {
  return {
    id: 1,
    project_id: 10,
    specification_id: 5,
    statement_id: null,
    statement_code: 'УТ-001',
    statement_kind: 'rejecting',
    statement_kind_label: 'Отвергающее',
    parameter_code: 'C1.visibility_m',
    source: 'Датчик видимости',
    error_value: 25,
    frequency_hz: 1,
    fuzzy_support_low: null,
    fuzzy_support_high: null,
    fuzzy_core_low: null,
    fuzzy_core_high: null,
    lambda_out: 0.5,
    lambda_in: 1,
    thresholds_valid: true,
    forecast_horizon_sec: 180,
    reaction: 'Реакция по автомату',
    request_rule: 'Один запрос при ВВО ≤ МВР + Δ',
    tick_sec: 1,
    notes: '',
    updated_at: null,
    ...overrides,
  }
}

function renderWithClient(element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>)
}

describe('MonitorTab', () => {
  beforeEach(() => {
    getMock.mockReset()
  })

  it('показывает предупреждение при λ_out ≥ λ_in', async () => {
    getMock.mockImplementation((url: string) => {
      if (url.endsWith('/specification')) return Promise.resolve(SPEC)
      if (url.endsWith('/monitor')) return Promise.resolve([monitorRow({ lambda_out: 0.9, lambda_in: 0.6 })])
      return Promise.resolve([])
    })
    renderWithClient(<MonitorTab projectId={10} canEdit={false} />)
    const warning = await screen.findByTestId('monitor-warning')
    expect(warning).toHaveTextContent('λ_out < λ_in')
    expect(warning).toHaveTextContent('λ_out = 0,9')
  })

  it('не показывает предупреждение при корректных порогах', async () => {
    getMock.mockImplementation((url: string) => {
      if (url.endsWith('/specification')) return Promise.resolve(SPEC)
      if (url.endsWith('/monitor')) return Promise.resolve([monitorRow()])
      return Promise.resolve([])
    })
    renderWithClient(<MonitorTab projectId={10} canEdit={false} />)
    await screen.findByText('C1.visibility_m')
    expect(screen.queryByTestId('monitor-warning')).not.toBeInTheDocument()
  })
})

describe('MonitorDialog', () => {
  it('предупреждает о недопустимых порогах при вводе', async () => {
    renderWithClient(
      <MonitorDialog
        open
        onOpenChange={vi.fn()}
        projectId={10}
        specId={5}
        editing={monitorRow()}
        statements={[]}
        onSaved={vi.fn()}
      />,
    )
    const user = userEvent.setup()
    const lambdaIn = screen.getByLabelText('λ_in')
    await user.clear(lambdaIn)
    await user.type(lambdaIn, '0,4')
    await waitFor(() => {
      expect(screen.getByTestId('monitor-threshold-warning')).toHaveTextContent('λ_out < λ_in')
    })
    await user.clear(lambdaIn)
    await user.type(lambdaIn, '0,95')
    await waitFor(() => {
      expect(screen.queryByTestId('monitor-threshold-warning')).not.toBeInTheDocument()
    })
  })
})
