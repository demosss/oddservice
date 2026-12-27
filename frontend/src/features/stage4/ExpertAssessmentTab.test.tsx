import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { api } from '@/lib/api'
import type { FunctionParameter, Stage4Function } from '@/types'

import { ExpertAssessmentTab } from './ExpertAssessmentTab'

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
  ApiError: class ApiError extends Error {},
}))

const functions: Stage4Function[] = [
  {
    id: 11,
    project_id: 1,
    code: 'ФН-01',
    name: 'Удержание на траектории',
    tasks: '',
    norm_requirement_code: null,
    is_critical: true,
    phase_codes: ['Ф-01'],
    implementation_stages: { obtain: 'А', analyze: 'А', decide: 'А', execute: 'А' },
    supervision: '',
    mode: 'ОА',
    depends_on: [],
    typical_function: '',
    notes: '',
    sort_order: 1,
  },
]

const parameters: FunctionParameter[] = Array.from({ length: 5 }, (_, index) => ({
  code: `C1.p${index + 1}`,
  name: `Параметр ${index + 1}`,
  definition: null,
  data_type: 'num',
  unit: 'м',
  level: 1,
  applicable: true,
  mean_score: index === 0 ? 5 : null,
  is_significant: index === 0,
}))

function renderTab() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <ExpertAssessmentTab projectId={1} canEdit canContribute />
    </QueryClientProvider>,
  )
}

describe('ExpertAssessmentTab', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockImplementation((url: string) => {
      if (url === '/projects/1/stage4/functions') return Promise.resolve(functions)
      if (url === '/stage4/functions/11/parameters') return Promise.resolve(parameters)
      if (url === '/stage4/functions/11/expert-rounds') return Promise.resolve([])
      return Promise.reject(new Error(`Неожиданный GET ${url}`))
    })
    vi.mocked(api.put).mockResolvedValue(parameters)
    vi.mocked(api.post).mockResolvedValue({
      id: 101,
      classification_id: 2,
      function_id: 11,
      round_number: 1,
      status: 'open',
      m: 0,
      n: 5,
    })
  })

  it('сохраняет применимые параметры и создаёт тур для выбранной функции', async () => {
    const user = userEvent.setup()
    renderTab()

    expect(await screen.findByText('Протокол туров функции ФН-01')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'ФН-01 — Удержание на траектории' })).toBeInTheDocument()
    expect(await screen.findByText('Значимый')).toBeInTheDocument()

    await user.click(screen.getByLabelText('Применимость параметра C1.p5'))
    await user.click(screen.getByRole('button', { name: 'Сохранить состав' }))
    expect(api.put).toHaveBeenCalledWith('/stage4/functions/11/parameters', {
      parameter_codes: ['C1.p1', 'C1.p2', 'C1.p3', 'C1.p4'],
    })

    await user.click(screen.getByRole('button', { name: 'Новый тур' }))
    expect(api.post).toHaveBeenCalledWith('/stage4/functions/11/expert-rounds')
  })
})
