import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ClassificationPage } from '@/features/classification/ClassificationPage'
import type {
  Classification,
  ClassificationDetail,
  ProjectDetail,
  TransportProfile,
} from '@/types'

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

function makeProject(role: ProjectDetail['role'] = 'owner'): ProjectDetail {
  return {
    id: 1,
    name: 'Проект',
    description: '',
    transport_profile_id: 2,
    transport_profile_code: 'sea',
    transport_profile_name: 'Морской транспорт',
    owner_id: 1,
    role,
    status: 'active',
    created_at: '2026-01-01T10:00:00',
    updated_at: '2026-01-01T10:00:00',
    terminology_overrides: {},
    settings: {},
    members: [],
  }
}

const profiles: TransportProfile[] = [
  {
    id: 2,
    code: 'sea',
    name: 'Морской транспорт',
    description: '',
    is_builtin: true,
    config: { terms: {} },
  },
  {
    id: 3,
    code: 'railway',
    name: 'Железнодорожный транспорт',
    description: '',
    is_builtin: true,
    config: { terms: {} },
  },
]

const classification: Classification = {
  id: 10,
  project_id: 1,
  name: 'Классификация ОЭП',
  transport_profile_id: 2,
  transport_profile_code: 'sea',
  transport_profile_name: 'Морской транспорт',
  version: '1.0.0',
  status: 'draft',
  parameters_count: 1,
  published_at: null,
  created_at: '2026-01-01T10:00:00',
  updated_at: '2026-01-01T10:00:00',
  parent_classification_id: null,
}

const detail: ClassificationDetail = {
  ...classification,
  pending_changes: true,
  parameters: [
    {
      id: 100,
      classification_id: 10,
      code: 'C1',
      layer_code: 'C1',
      level: 0,
      parent_id: null,
      name: 'Внешняя среда',
      transport_scope: [],
      data_type: 'layer',
      unit: null,
      value_domain: {},
      assignment_method: 'restrictive',
      typical_functions: null,
      definition: null,
      is_calculated: false,
      calc_formula: null,
      calc_inputs: [],
      empirical_source: null,
      relative_error: null,
      influence_functions: null,
      measurement: {},
      origin_stage: '1',
      origin_ref: null,
      is_significant: false,
      significance_score: null,
      created_at: '2026-01-01T10:00:00',
      updated_at: '2026-01-01T10:00:00',
    },
  ],
}

function renderPage(project: ProjectDetail = makeProject()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  function Layout() {
    return <Outlet context={{ project }} />
  }
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/projects/1/classification']}>
        <Routes>
          <Route path="/projects/:projectId" element={<Layout />}>
            <Route path="classification" element={<ClassificationPage />} />
            <Route
              path="classification/parameters/:parameterId"
              element={<div>Редактор</div>}
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ClassificationPage', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
    apiMocks.post.mockReset()
    apiMocks.patch.mockReset()
    apiMocks.delete.mockReset()
  })

  it('показывает четыре способа создания, когда классификаций нет', async () => {
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/projects/1/classifications') return []
      if (path === '/transport-profiles') return profiles
      throw new Error(`Неожиданный путь: ${path}`)
    })
    renderPage()

    expect(await screen.findByText('Пустая классификация')).toBeInTheDocument()
    expect(screen.getByText('Из шаблона вида транспорта')).toBeInTheDocument()
    expect(screen.getByText('Загрузить из JSON')).toBeInTheDocument()
    expect(screen.getByText('Копия существующей')).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(4)
    await screen.findByRole('option', { name: 'Морской транспорт' })
    expect(screen.getByLabelText(/Вид транспорта/)).toHaveValue('2')
  })

  it('создаёт пустую классификацию с заданным названием', async () => {
    const user = userEvent.setup()
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/projects/1/classifications') return []
      if (path === '/transport-profiles') return profiles
      if (path === '/classifications/10') return detail
      throw new Error(`Неожиданный путь: ${path}`)
    })
    apiMocks.post.mockResolvedValue(detail)
    renderPage()

    const nameInput = await screen.findByLabelText(/Название классификации/)
    await screen.findByRole('option', { name: 'Морской транспорт' })
    await user.clear(nameInput)
    await user.type(nameInput, 'Морская классификация')
    await user.click(screen.getByRole('button', { name: 'Создать классификацию' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith('/projects/1/classifications', {
        name: 'Морская классификация',
        mode: 'empty',
        transport_profile_id: 2,
      }),
    )
  })

  it('передаёт выбранный вид транспорта при создании классификации', async () => {
    const user = userEvent.setup()
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/projects/1/classifications') return []
      if (path === '/transport-profiles') return profiles
      if (path === '/classifications/10') return detail
      throw new Error(`Неожиданный путь: ${path}`)
    })
    apiMocks.post.mockResolvedValue(detail)
    renderPage()

    const profileSelect = await screen.findByLabelText(/Вид транспорта/)
    await screen.findByRole('option', { name: 'Железнодорожный транспорт' })
    await user.selectOptions(profileSelect, '3')
    await user.click(screen.getByRole('button', { name: 'Создать классификацию' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith('/projects/1/classifications', {
        name: 'Классификация ОЭП',
        mode: 'empty',
        transport_profile_id: 3,
      }),
    )
  })

  it('показывает неопубликованные изменения и переключает представление', async () => {
    const user = userEvent.setup()
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/projects/1/classifications') return [classification]
      if (path === '/classifications/10') return detail
      if (path === '/classifications/10/versions') return []
      throw new Error(`Неожиданный путь: ${path}`)
    })
    renderPage()

    expect(
      await screen.findByRole('heading', { name: 'Этап 1. Классификация параметров' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Классификация ОЭП\. Публикация/)).toBeInTheDocument()
    expect(screen.getByText('v1.0.0')).toBeInTheDocument()
    expect(screen.getByText('Есть неопубликованные изменения')).toBeInTheDocument()
    expect(screen.getByText('Внешняя среда')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Таблица' }))
    expect(await screen.findByText('Таблица параметров (форма 1.1)')).toBeInTheDocument()
    expect(screen.getAllByText('C1').length).toBeGreaterThan(0)
    expect(screen.getByText('Внешняя среда')).toBeInTheDocument()
  })

  it('открывает диалог публикации и отправляет примечание и основание', async () => {
    const user = userEvent.setup()
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/projects/1/classifications') return [classification]
      if (path === '/classifications/10') return detail
      throw new Error(`Неожиданный путь: ${path}`)
    })
    apiMocks.post.mockResolvedValue({
      version: '1.0.0',
      status: 'published',
      published_at: '2026-01-02T10:00:00',
      change_kind: 'initial',
    })
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Опубликовать' }))
    await user.type(await screen.findByLabelText('Примечание к версии'), 'Первая версия')
    await user.type(screen.getByLabelText('Основание'), 'Шаг 1.9')
    await user.click(screen.getByRole('button', { name: 'Опубликовать' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith('/classifications/10/publish', {
        note: 'Первая версия',
        basis: 'Шаг 1.9',
      }),
    )
  })

  it('запрещает публикацию наблюдателю', async () => {
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/projects/1/classifications') return [classification]
      if (path === '/classifications/10') return detail
      throw new Error(`Неожиданный путь: ${path}`)
    })
    renderPage(makeProject('viewer'))

    const publishButton = await screen.findByRole('button', { name: 'Опубликовать' })
    expect(publishButton).toBeDisabled()
  })
})
