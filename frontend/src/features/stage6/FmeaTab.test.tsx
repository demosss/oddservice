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
import { FmeaTab } from '@/features/stage6/FmeaTab'
import type { Stage6Event } from '@/types'

const getMock = api.get as unknown as Mock

function makeEvent(): Stage6Event {
  return {
    id: 1,
    project_id: 10,
    code: 'Z-01',
    group: 'sensors',
    group_label: 'Датчики',
    name: 'Отказ лидара',
    failed_elements: ['Э-01'],
    detection_method: 'Самодиагностика',
    affected_functions: ['ФН-01'],
    phase_codes: ['Ф-01'],
    consequence_cascade: '',
    severity_s: 4,
    occurrence_o: 4,
    detection_d: 4,
    rpn: 64,
    priority: 'medium',
    priority_label: 'Средний',
    nud_type: 'none',
    nud_label: 'НУД не выявлено',
    nud_agent: null,
    reaction: 'continue_rod',
    reaction_label: 'Продолжить в СОЭП',
    event_class: 'жёсткая',
    notes: '',
  }
}

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <FmeaTab projectId={10} canEdit />
    </QueryClientProvider>,
  )
}

describe('FmeaTab', () => {
  beforeEach(() => {
    getMock.mockReset()
    getMock.mockImplementation((path: string) => {
      if (path.endsWith('/stage6/events')) return Promise.resolve([makeEvent()])
      return Promise.resolve(null)
    })
  })

  it('пересчитывает RPN и приоритет в форме при вводе баллов', async () => {
    const user = userEvent.setup()
    renderTab()

    await waitFor(() => expect(screen.getByTestId('fmea-rpn')).toHaveTextContent('64'))
    expect(screen.getByTestId('fmea-priority')).toHaveTextContent('Средний')

    const severity = screen.getByLabelText(/Тяжесть S/)
    await user.clear(severity)
    await user.type(severity, '9')

    expect(screen.getByTestId('fmea-rpn')).toHaveTextContent('144')
    expect(screen.getByTestId('fmea-priority')).toHaveTextContent('Высокий')
  })
})
