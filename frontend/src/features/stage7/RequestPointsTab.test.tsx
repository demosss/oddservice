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
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

import { api } from '@/lib/api'
import { RequestPointsTab } from '@/features/stage7/RequestPointsTab'
import type { Stage7RequestPointComputed } from '@/types'

const getMock = api.get as unknown as Mock
const postMock = api.post as unknown as Mock

function computed(): Stage7RequestPointComputed {
  return {
    v: 4.2,
    mvr_sec: 90,
    delta_sec: 90,
    mvr_plus_delta_sec: 180,
    t_per_sec: 60,
    d_rs_m: 500,
    reaction_distance_m: 756,
    transfer_distance_m: 252,
    maneuver_distance_m: 500,
    d_req_m: 1256,
    ksr_sec: 190,
    satisfied: true,
    transfer_ok: true,
    formula: 'd_req = v·(МВР + Δ) + max(v·t_пер; d_рс)',
    substitution: 'd_req = 4.2·(90 + 90) + max(4.2·60; 500) = 756 + 500 = 1256 м',
  }
}

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <RequestPointsTab projectId={10} canEdit />
    </QueryClientProvider>,
  )
}

describe('RequestPointsTab', () => {
  beforeEach(() => {
    getMock.mockReset()
    postMock.mockReset()
    getMock.mockImplementation((path: string) => {
      if (path.endsWith('/stage7/ksr-states')) {
        return Promise.resolve({
          states: { НУ: 190, КУ: 190, ОА: 190, СМР: 0, АСт: 0 },
          targets: ['СМР', 'АСт'],
          transitions_count: 5,
          formula: 'КСР(s) = min по путям',
        })
      }
      if (path.endsWith('/stage7/request-points')) return Promise.resolve([])
      return Promise.resolve(null)
    })
    postMock.mockResolvedValue(computed())
  })

  it('рассчитывает точку запроса через API и показывает d_req и проверку', async () => {
    const user = userEvent.setup()
    renderTab()

    await waitFor(() => expect(screen.getByTestId('ksr-state-ОА')).toHaveTextContent('190 с'))
    await user.click(screen.getByRole('button', { name: /Добавить точку/ }))
    await user.click(screen.getByRole('button', { name: /Рассчитать/ }))

    await waitFor(() =>
      expect(screen.getByTestId('request-preview-dreq')).toHaveTextContent('d_req = 1256 м'),
    )
    expect(screen.getByTestId('request-preview-status')).toHaveTextContent('выполнено')
    expect(screen.getByTestId('request-preview-substitution')).toHaveTextContent('1256')
    expect(postMock).toHaveBeenCalledWith(
      '/projects/10/stage7/request-points/compute',
      expect.objectContaining({ v: 4.2, d_rs: 500, t_per: 60, ksr_sec: 190 }),
    )
  })
})
