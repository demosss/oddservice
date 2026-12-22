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
  toast: { success: vi.fn(), error: vi.fn() },
}))

import { api } from '@/lib/api'
import { OoaTab } from '@/features/stage5/OoaTab'
import type { Stage5Ooa, Stage5Pair } from '@/types'

const getMock = api.get as unknown as Mock
const putMock = api.put as unknown as Mock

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

function makeOoa(overrides: Partial<Stage5Ooa> = {}): Stage5Ooa {
  return {
    id: null,
    pair_id: 1,
    pair_code: 'П-01',
    event_text: '',
    control_config: '',
    ksr_calc: '',
    ksr_sec: null,
    mvr_sec: 90,
    delta_sec: 90,
    transfer_time_sec: 60,
    ooa: false,
    mode: '',
    v_lim: null,
    inputs: {},
    notes: '',
    updated_at: null,
    recommended_mode: '',
    mvr_plus_delta_sec: null,
    defaults: {
      preliminary_tmr_remote_seconds: 90,
      preliminary_tmr_onboard_seconds: 1200,
      time_margin_delta_seconds: 90,
      transfer_time_seconds: 60,
      t_per_seconds: 60,
    },
    ...overrides,
  }
}

function renderTab() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <OoaTab projectId={10} canEdit initialPairId={1} />
    </QueryClientProvider>,
  )
}

describe('OoaTab', () => {
  let currentOoa: Stage5Ooa

  beforeEach(() => {
    getMock.mockReset()
    putMock.mockReset()
    currentOoa = makeOoa()
    getMock.mockImplementation((path: string) => {
      if (path.endsWith('/stage5/pairs')) return Promise.resolve([makePair()])
      if (path.endsWith('/stage5/pairs/1/ooa')) return Promise.resolve(currentOoa)
      return Promise.resolve(null)
    })
    putMock.mockImplementation(() => {
      currentOoa = makeOoa({
        id: 3,
        event_text: 'Опасный объект',
        control_config: 'L1R1',
        ksr_sec: 290,
        ooa: true,
        mode: 'ОА',
        recommended_mode: 'ОА',
        mvr_plus_delta_sec: 180,
        ksr_calc:
          'Событие: T_зона = min(d_зона / vg − t_пер; (d_зона − d_рс) / vg) = 340 с. T_обн = (R_o − D_дейст) / v_сбл = 290 с. КСР события = 290 с. Условие ОА: КСР = 290 с > МВР + Δ = 180 с. ООА = да',
        inputs: { v: 5, d_zone: 2000, t_per: 60, d_rs: 200, r_o: 3000, d_action: 100, v_close: 10 },
      })
      return Promise.resolve(currentOoa)
    })
  })

  it('рассчитывает КСР и показывает результат ООА через API', async () => {
    const user = userEvent.setup()
    renderTab()

    const v = await screen.findByLabelText(/Скорость vg/)
    await user.type(v, '5')
    await user.type(screen.getByLabelText(/Расстояние до зоны/), '2000')
    await user.clear(screen.getByLabelText(/Время перехода/))
    await user.type(screen.getByLabelText(/Время перехода/), '60')
    await user.clear(screen.getByLabelText(/Расстояние d_рс/))
    await user.type(screen.getByLabelText(/Расстояние d_рс/), '200')
    await user.type(screen.getByLabelText(/Дальность обнаружения R_o/), '3000')
    await user.type(screen.getByLabelText(/Требуемая дальность действия/), '100')
    await user.type(screen.getByLabelText(/Скорость сближения/), '10')
    await user.type(screen.getByLabelText(/Событие, требующее участия человека/), 'Опасный объект')
    await user.type(screen.getByLabelText(/Конфигурация контроля/), 'L1R1')

    await user.click(screen.getByRole('button', { name: 'Рассчитать и сохранить' }))

    await waitFor(() => expect(putMock).toHaveBeenCalled())
    expect(putMock).toHaveBeenCalledWith(
      '/projects/10/stage5/pairs/1/ooa',
      expect.objectContaining({
        event_text: 'Опасный объект',
        control_config: 'L1R1',
        mode: 'КУ',
        mvr_sec: 90,
        delta_sec: 90,
        inputs: expect.objectContaining({
          v: 5,
          d_zone: 2000,
          t_per: 60,
          d_rs: 200,
          r_o: 3000,
          d_action: 100,
          v_close: 10,
        }),
      }),
    )

    const result = await screen.findByTestId('ooa-result')
    expect(result).toBeInTheDocument()
    expect(screen.getByTestId('ooa-ksr')).toHaveTextContent('290.00')
    expect(screen.getByTestId('ooa-mvr-delta')).toHaveTextContent('180.00')
    expect(screen.getByTestId('ooa-flag')).toHaveTextContent('ООА: да')
    expect(screen.getByTestId('ooa-calc')).toHaveTextContent('T_обн = (R_o − D_дейст) / v_сбл')
    expect(screen.getByTestId('ooa-recommended')).toHaveTextContent('ОА')
  })

  it('показывает предупреждение, когда условие ОА не выполнено', async () => {
    getMock.mockImplementation((path: string) => {
      if (path.endsWith('/stage5/pairs')) return Promise.resolve([makePair()])
      if (path.endsWith('/stage5/pairs/1/ooa')) {
        return Promise.resolve(
          makeOoa({
            id: 4,
            ksr_sec: 180,
            mvr_sec: 90,
            delta_sec: 90,
            ooa: false,
            mode: 'КУ',
            mvr_plus_delta_sec: 180,
            ksr_calc: 'Условие ОА: КСР = 180 с ≤ МВР + Δ = 180 с. ООА = нет',
          }),
        )
      }
      return Promise.resolve(null)
    })

    renderTab()

    const warning = await screen.findByTestId('ooa-warning')
    expect(warning).toHaveTextContent('Условие ОА не выполнено')
    expect(screen.getByTestId('ooa-flag')).toHaveTextContent('ООА: нет')
    const oaOption = screen.getByRole('option', { name: 'ОА' }) as HTMLOptionElement
    expect(oaOption.disabled).toBe(true)
  })
})
