import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SearchDialog } from './SearchDialog'
import type { SearchResult } from '@/types'

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: apiMocks }
})

const results: SearchResult[] = [
  {
    entity_type: 'parameter',
    id: 7,
    code: 'C1.visibility_m',
    title: 'Дальность видимости',
    subtitle: 'Внешняя среда',
    route: '/projects/1/classification/parameters/7',
  },
  {
    entity_type: 'normative_requirement',
    id: 3,
    code: 'НТ-01',
    title: 'Ограничить скорость',
    subtitle: 'видимость менее 500 м',
    route: '/projects/1/stages/2',
  },
]

function renderDialog(onOpenChange = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/projects/1']}>
        <Routes>
          <Route
            path="/projects/1"
            element={<SearchDialog projectId={1} open onOpenChange={onOpenChange} />}
          />
          <Route
            path="/projects/1/classification/parameters/7"
            element={<div>Страница параметра</div>}
          />
          <Route path="/projects/1/stages/2" element={<div>Страница этапа 2</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { onOpenChange }
}

describe('SearchDialog', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
  })

  it('показывает результаты по запросу и переходит по route', async () => {
    apiMocks.get.mockResolvedValue(results)
    const { onOpenChange } = renderDialog()
    const user = userEvent.setup()

    await user.type(screen.getByLabelText('Строка поиска'), 'видимость')

    await waitFor(
      () => {
        expect(apiMocks.get).toHaveBeenCalled()
      },
      { timeout: 1500 },
    )
    const call = apiMocks.get.mock.calls[0][0] as string
    expect(call.startsWith('/projects/1/search?q=')).toBe(true)
    expect(call).toContain('limit=10')

    const parameter = await screen.findByText('Дальность видимости')
    expect(screen.getByText('Параметры')).toBeInTheDocument()
    expect(screen.getByText('C1.visibility_m')).toBeInTheDocument()
    expect(screen.getByText('Нормативные требования')).toBeInTheDocument()

    await user.click(parameter)
    expect(await screen.findByText('Страница параметра')).toBeInTheDocument()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('не отправляет запрос при длине строки меньше 2 символов', async () => {
    renderDialog()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Строка поиска'), 'в')
    expect(screen.getByText('Введите не менее 2 символов.')).toBeInTheDocument()
    await new Promise((resolve) => window.setTimeout(resolve, 400))
    expect(apiMocks.get).not.toHaveBeenCalled()
  })
})
