import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ParameterEditorPage } from '@/features/classification/ParameterEditorPage'
import type {
  ClassificationDetail,
  Parameter,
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

const project: ProjectDetail = {
  id: 1,
  name: 'Проект',
  description: '',
  transport_profile_id: 2,
  transport_profile_code: 'sea',
  transport_profile_name: 'Морской транспорт',
  owner_id: 1,
  role: 'owner',
  status: 'active',
  created_at: '2026-01-01T10:00:00',
  updated_at: '2026-01-01T10:00:00',
  terminology_overrides: {},
  settings: {},
  members: [],
}

const profile: TransportProfile = {
  id: 2,
  code: 'sea',
  name: 'Морской транспорт',
  description: '',
  is_builtin: true,
  config: { terms: {} },
}

const layer: Parameter = {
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
}

const parameter: Parameter = {
  ...layer,
  id: 5,
  code: 'C1.visibility_m',
  level: 1,
  parent_id: 100,
  name: 'Дальность видимости',
  data_type: 'num',
  unit: 'м',
  value_domain: { min: 0, max: 100, step: 10, include_min: true, include_max: true },
  definition: 'Расстояние, на котором различим объект.',
  origin_stage: '1',
}

const classificationDetail: ClassificationDetail = {
  id: 10,
  project_id: 1,
  name: 'Классификация ОЭП',
  transport_profile_id: 2,
  transport_profile_code: 'sea',
  transport_profile_name: 'Морской транспорт',
  version: '1.0.0',
  status: 'draft',
  parameters_count: 2,
  published_at: null,
  created_at: '2026-01-01T10:00:00',
  updated_at: '2026-01-01T10:00:00',
  parent_classification_id: null,
  pending_changes: true,
  parameters: [layer, parameter],
}

function renderPage(initialEntry = '/projects/1/classification/parameters/5?classificationId=10') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  function Layout() {
    return <Outlet context={{ project }} />
  }
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/projects/:projectId" element={<Layout />}>
            <Route path="classification" element={<div>Страница классификации</div>} />
            <Route
              path="classification/parameters/:parameterId"
              element={<ParameterEditorPage />}
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ParameterEditorPage', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
    apiMocks.post.mockReset()
    apiMocks.patch.mockReset()
    apiMocks.delete.mockReset()
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/parameters/5') return parameter
      if (path === '/classifications/10') return classificationDetail
      if (path === '/transport-profiles') return [profile]
      throw new Error(`Неожиданный путь: ${path}`)
    })
    apiMocks.patch.mockResolvedValue(parameter)
    apiMocks.post.mockResolvedValue(parameter)
    apiMocks.delete.mockResolvedValue(undefined)
  })

  it('загружает поля форм 1.1–1.3 и сохраняет параметр', async () => {
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Параметр C1.visibility_m' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Идентификатор/)).toHaveValue('C1.visibility_m')
    expect(screen.getByLabelText(/Название/)).toHaveValue('Дальность видимости')
    expect(screen.getByLabelText('Единица измерения')).toHaveValue('м')
    expect(screen.getByLabelText('Минимальное значение')).toHaveValue(0)
    expect(screen.getByLabelText('Максимальное значение')).toHaveValue(100)
    expect(screen.queryByText('Вид транспорта')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Паспорт' }))
    expect(screen.getByLabelText('Определение')).toHaveValue(
      'Расстояние, на котором различим объект.',
    )

    await user.click(screen.getByRole('tab', { name: 'Расчётная модель' }))
    expect(screen.getByLabelText('Формула')).toBeInTheDocument()
    expect(screen.getByLabelText('Относительная ошибка модели')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Измерение' }))
    expect(screen.getByLabelText('Источники данных (основной, резервные)')).toBeInTheDocument()
    expect(screen.getByLabelText('Мера расширения ОЭП')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() =>
      expect(apiMocks.patch).toHaveBeenCalledWith(
        '/parameters/5',
        expect.objectContaining({
          code: 'C1.visibility_m',
          layer_code: 'C1',
          level: 1,
          parent_id: 100,
          name: 'Дальность видимости',
          data_type: 'num',
          unit: 'м',
          value_domain: {
            include_min: true,
            include_max: true,
            min: 0,
            max: 100,
            step: 10,
          },
          assignment_method: 'restrictive',
          definition: 'Расстояние, на котором различим объект.',
        }),
      ),
    )
  })

  it('показывает ошибку валидации при пустом названии', async () => {
    const user = userEvent.setup()
    renderPage()

    const nameInput = await screen.findByLabelText(/Название/)
    await user.clear(nameInput)
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))

    expect(await screen.findByText('Укажите название параметра')).toBeInTheDocument()
    expect(apiMocks.patch).not.toHaveBeenCalled()
  })

  it('создаёт новый слой с типом layer', async () => {
    const user = userEvent.setup()
    renderPage(
      '/projects/1/classification/parameters/new?classificationId=10&level=0',
    )

    expect(await screen.findByRole('heading', { name: 'Новый параметр' })).toBeInTheDocument()
    await user.type(screen.getByLabelText(/Идентификатор/), 'C8')
    await user.type(screen.getByLabelText(/Название/), 'Прочие факторы')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith(
        '/classifications/10/parameters',
        expect.objectContaining({
          code: 'C8',
          layer_code: 'C8',
          level: 0,
          name: 'Прочие факторы',
          data_type: 'layer',
          value_domain: {},
        }),
      ),
    )
  })
})
