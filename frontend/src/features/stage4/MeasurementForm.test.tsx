import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MeasurementForm } from '@/features/stage4/MeasurementForm'
import type { MeasurementItem } from '@/types'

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

const item: MeasurementItem = {
  id: 7,
  code: 'C1.visibility_m',
  name: 'Дальность видимости',
  layer_code: 'C1',
  is_significant: true,
  measurement: {
    sources: { main: 'Лидар', backup: ['Радар'] },
    accuracy_operating: '± 2 %',
    update_rate_hz: 10,
    latency_sec: 0.2,
    receiver: 'автоматика',
    forecast_horizon_sec: 30,
    surrogate: null,
    control_by_phase: { 'Ф-01': 'измерение', 'Ф-02': 'прогноз' },
    expansion_measure: null,
  },
  missing: [],
  missing_labels: [],
  complete: true,
}

const phases = [
  { code: 'Ф-01', name: 'Фарватер' },
  { code: 'Ф-02', name: 'Открытое море' },
]

function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MeasurementForm projectId={5} item={item} phases={phases} canEdit />
    </QueryClientProvider>,
  )
}

describe('MeasurementForm', () => {
  beforeEach(() => {
    apiMocks.patch.mockReset()
    apiMocks.patch.mockResolvedValue({ ...item, complete: true })
  })

  it('сохраняет паспорт измерения через PATCH /measurement/{id}', async () => {
    const user = userEvent.setup()
    renderForm()

    const receiver = screen.getByLabelText('Получатель значения')
    await user.clear(receiver)
    await user.type(receiver, 'удалённый оператор')

    const latency = screen.getByLabelText('Задержка, с')
    await user.clear(latency)
    await user.type(latency, '0.4')

    await user.click(screen.getByRole('button', { name: /Сохранить паспорт/ }))

    await waitFor(() => {
      expect(apiMocks.patch).toHaveBeenCalledTimes(1)
    })
    expect(apiMocks.patch).toHaveBeenCalledWith(
      '/projects/5/stage4/measurement/7',
      {
        sources: { main: 'Лидар', backup: ['Радар'] },
        accuracy_operating: '± 2 %',
        update_rate_hz: 10,
        latency_sec: 0.4,
        receiver: 'удалённый оператор',
        forecast_horizon_sec: 30,
        surrogate: null,
        control_by_phase: { 'Ф-01': 'измерение', 'Ф-02': 'прогноз' },
        expansion_measure: null,
      },
    )
  })

  it('блокирует сохранение без права редактирования', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <QueryClientProvider client={queryClient}>
        <MeasurementForm projectId={5} item={item} phases={phases} canEdit={false} />
      </QueryClientProvider>,
    )
    expect(screen.getByRole('button', { name: /Сохранить паспорт/ })).toBeDisabled()
  })
})
