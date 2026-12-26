import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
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
import { MeasureEffectPanel } from '@/features/stage8/MetricsTab'

const getMock = api.get as unknown as Mock

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MeasureEffectPanel projectId={10} specId={5} canEdit={false} conditions={['основной']} />
    </QueryClientProvider>,
  )
}

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/Δρ/), '0.05')
  await user.type(screen.getByLabelText('T_год, ч'), '2000')
  await user.type(screen.getByLabelText('c_ч, стоимость часа'), '1500')
  await user.type(screen.getByLabelText('K, приведённые затраты'), '50000')
}

describe('MeasureEffectPanel', () => {
  beforeEach(() => {
    getMock.mockReset()
    getMock.mockResolvedValue([])
  })

  it('выводит «Мера окупается» при η > 1', async () => {
    const user = userEvent.setup()
    renderPanel()
    await fill(user)
    const result = screen.getByTestId('measure-effect-result')
    expect(within(result).getByText('Мера окупается')).toBeInTheDocument()
    expect(result).toHaveTextContent('3')
  })

  it('выводит «Мера не окупается» при η ≤ 1', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.type(screen.getByLabelText(/Δρ/), '0,001')
    await user.type(screen.getByLabelText('T_год, ч'), '100')
    await user.type(screen.getByLabelText('c_ч, стоимость часа'), '100')
    await user.type(screen.getByLabelText('K, приведённые затраты'), '50000')
    const result = screen.getByTestId('measure-effect-result')
    expect(within(result).getByText('Мера не окупается')).toBeInTheDocument()
  })
})
