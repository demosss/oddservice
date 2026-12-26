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
import { MapTab } from '@/features/stage7/MapTab'
import { RequirementsTab } from '@/features/stage7/RequirementsTab'
import { ShareTab } from '@/features/stage7/ShareTab'
import type {
  Stage7CommCheck,
  Stage7MapBuildResult,
  Stage7MapCell,
  Stage7MapSettings,
  Stage7OaShare,
} from '@/types'

const getMock = api.get as unknown as Mock
const postMock = api.post as unknown as Mock

function mapCell(id: number, start: number, end: number, mode: Stage7MapCell['mode']): Stage7MapCell {
  return {
    id,
    project_id: 10,
    condition_key: 'основной',
    start_pos: start,
    end_pos: end,
    length: end - start,
    phase_code: mode === 'ОА' ? 'Ф-01' : 'Ф-02',
    section_code: mode === 'ОА' ? 'УЧ-01' : 'УЧ-02',
    node_code: null,
    mode,
    mode_label: mode,
    v_lim: 2,
    request_point: null,
    time_sec: (end - start) / 2,
    created_at: null,
  }
}

const SETTINGS: Stage7MapSettings = {
  map_cell_size: 500,
  target_oa_share: 0.6,
  condition_keys: ['основной'],
  condition_keys_source: 'stage3',
  l_min: 1000,
}

const CELLS = [mapCell(1, 0, 1000, 'ОА'), mapCell(2, 1000, 2000, 'КУ')]

function share(overrides: Partial<Stage7OaShare> = {}): Stage7OaShare {
  return {
    id: 1,
    project_id: 10,
    condition_key: 'основной',
    has_map: true,
    rho_time: 0.5,
    rho_length: 0.5,
    target_rho: 0.6,
    target_defined: true,
    n_ho: 1,
    n_transitions: 1,
    meets_target: false,
    total_length: 2000,
    total_time_sec: 1000,
    cells_count: 2,
    notes: '',
    updated_at: null,
    ...overrides,
  }
}

function renderWithClient(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('MapTab', () => {
  it('показывает таблицу формы 7.7 и полосу карты для условия', async () => {
    getMock.mockImplementation(async (path: string) => {
      if (path.endsWith('/stage7/map/settings')) return SETTINGS
      if (path.endsWith('/stage7/map')) return CELLS
      throw new Error(`Неожиданный запрос ${path}`)
    })
    renderWithClient(<MapTab projectId={10} canEdit />)
    expect(await screen.findByText('Режим (основной)')).toBeInTheDocument()
    expect(screen.getByText('v_lim (основной)')).toBeInTheDocument()
    expect(screen.getByText('Точка запроса')).toBeInTheDocument()
    expect(await screen.findAllByTestId('odd-map-segment')).toHaveLength(2)
    expect(screen.getByText('Ячеек: 2')).toBeInTheDocument()
    expect(screen.getAllByText('Ф-02').length).toBeGreaterThan(0)
  })

  it('строит карту, показывает предупреждения и удалённые короткие участки', async () => {
    getMock.mockImplementation(async (path: string) => {
      if (path.endsWith('/stage7/map/settings')) return SETTINGS
      if (path.endsWith('/stage7/map')) return []
      throw new Error(`Неожиданный запрос ${path}`)
    })
    const built: Stage7MapBuildResult = {
      condition_key: 'основной',
      cell_size: 500,
      l_min: 1000,
      cells: CELLS,
      share: share(),
      removed_short: [{ start: 500, end: 1000, length: 500, from_mode: 'ОА', to_mode: 'КУ' }],
      kept_short: [],
      warnings: ['Точки запроса не размещены: расстояния d_req не рассчитаны (форма 7.5)'],
    }
    postMock.mockResolvedValue(built)
    renderWithClient(<MapTab projectId={10} canEdit />)
    const button = await screen.findByRole('button', { name: /Построить карту/ })
    await waitFor(() => expect(button).toBeEnabled())
    await userEvent.click(button)
    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith('/projects/10/stage7/map/build', {
        condition_key: 'основной',
        cell_size: 500,
      }),
    )
    const report = await screen.findByTestId('map-build-report')
    expect(report).toHaveTextContent('Устранено коротких участков: 1')
    expect(report).toHaveTextContent('ОА → КУ')
    expect(report).toHaveTextContent('Точки запроса не размещены')
  })

  it('не даёт строить карту без прав на изменение', async () => {
    getMock.mockImplementation(async (path: string) =>
      path.endsWith('/stage7/map/settings') ? SETTINGS : CELLS,
    )
    renderWithClient(<MapTab projectId={10} canEdit={false} />)
    const button = await screen.findByRole('button', { name: /Построить карту/ })
    expect(button).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Изменить' })).not.toBeInTheDocument()
  })
})

describe('ShareTab', () => {
  it('показывает предупреждение при недостижении цели и строки формы 7.8', async () => {
    getMock.mockImplementation(async (path: string) => {
      if (path.endsWith('/stage7/oa-share')) return [share()]
      if (path.endsWith('/stage7/expansion-measures')) {
        return [
          {
            id: 5,
            project_id: 10,
            condition_key: 'основной',
            section_label: 'УЧ-02 (1000–2000)',
            k_star: 'technical',
            k_star_label: 'Технический',
            measure: 'Регулярные промеры перекатов',
            expected_effect: 'Расширение ООА',
            addressee: '5',
            addressee_label: 'Этап 5 (границы)',
            status: 'proposed',
            status_label: 'Предложена',
            notes: '',
            updated_at: null,
          },
        ]
      }
      throw new Error(`Неожиданный запрос ${path}`)
    })
    renderWithClient(<ShareTab projectId={10} canEdit />)
    expect(await screen.findByTestId('share-unmet-warning')).toHaveTextContent('основной')
    expect(screen.getByTestId('oa-share-status')).toHaveTextContent('Цель не достигнута')
    expect(screen.getAllByText('Регулярные промеры перекатов').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Технический').length).toBeGreaterThan(0)
    expect(screen.getByText('Ожидаемый эффект, адресат')).toBeInTheDocument()
  })

  it('не показывает предупреждение, если цель достигнута', async () => {
    getMock.mockImplementation(async (path: string) => {
      if (path.endsWith('/stage7/oa-share')) return [share({ meets_target: true, rho_time: 0.7 })]
      return []
    })
    renderWithClient(<ShareTab projectId={10} canEdit />)
    expect(await screen.findByTestId('oa-share-status')).toHaveTextContent('Цель достигнута')
    expect(screen.queryByTestId('share-unmet-warning')).not.toBeInTheDocument()
  })

  it('запрашивает подсказки мер для выбранного условия', async () => {
    getMock.mockImplementation(async (path: string) => {
      if (path.endsWith('/stage7/oa-share')) return [share()]
      if (path.endsWith('/stage7/expansion-measures')) return []
      if (path.includes('/expansion-measures/suggest')) {
        return [
          {
            condition_key: 'основной',
            section_label: 'УЧ-02 (1000–2000)',
            start: 1000,
            end: 2000,
            length: 1000,
            length_share: 0.5,
            phase_codes: ['Ф-02'],
            modes: ['КУ'],
            k_star: 'dynamic',
            k_star_label: 'Динамический',
            pair_codes: ['П-02'],
            corrected_functions: [],
            measure: 'Снизить скорость, изменить загрузку',
            expected_effect: 'Перевод участка в ОА увеличит долю ОА',
            addressee: '5',
            addressee_label: 'Этап 5 (границы)',
          },
        ]
      }
      throw new Error(`Неожиданный запрос ${path}`)
    })
    renderWithClient(<ShareTab projectId={10} canEdit />)
    const button = await screen.findByRole('button', { name: /Предложить меры/ })
    await userEvent.click(button)
    const list = await screen.findByTestId('measure-suggestions')
    expect(list).toHaveTextContent('УЧ-02 (1000–2000)')
    expect(list).toHaveTextContent('Динамический')
    expect(list).toHaveTextContent('Снизить скорость')
    expect(getMock).toHaveBeenCalledWith(
      '/projects/10/stage7/expansion-measures/suggest?condition_key=%D0%BE%D1%81%D0%BD%D0%BE%D0%B2%D0%BD%D0%BE%D0%B9',
    )
  })
})

describe('RequirementsTab', () => {
  const check: Stage7CommCheck = {
    ok: false,
    gaps: [3],
    messages: ['Уровень 3 – потеря связи: нет правила сужения ПУЭ'],
    levels: [
      {
        level: 1,
        label: 'Уровень 1',
        has_rule: true,
        source: 'requirements',
        requirement_numbers: [1],
        allowed_phases: ['Ф-01'],
        rod_states: [],
      },
      {
        level: 2,
        label: 'Уровень 2',
        has_rule: true,
        source: 'rod_assessments',
        requirement_numbers: [],
        allowed_phases: [],
        rod_states: ['Связь уровень 2'],
      },
      {
        level: 3,
        label: 'Уровень 3',
        has_rule: false,
        source: null,
        requirement_numbers: [],
        allowed_phases: [],
        rod_states: [],
      },
    ],
  }

  it('показывает пробел правила сужения для уровня связи и таблицу требований', async () => {
    getMock.mockImplementation(async (path: string) => {
      if (path.endsWith('/stage7/requirements')) {
        return [
          {
            id: 1,
            project_id: 10,
            number: 1,
            group: 'communication',
            group_label: 'Связь',
            requirement: 'Все фазы допустимы',
            justification: 'Канал l95 не более 1 с',
            comm_quality_level: 1,
            allowed_phases: ['Ф-01'],
            alternative: '',
            notes: '',
            updated_at: null,
          },
        ]
      }
      if (path.endsWith('/stage7/comm-check')) return check
      if (path.endsWith('/stage3/phases')) return [{ id: 1, code: 'Ф-01', name: 'Плёс' }]
      throw new Error(`Неожиданный запрос ${path}`)
    })
    renderWithClient(<RequirementsTab projectId={10} canEdit />)
    const block = await screen.findByTestId('comm-check')
    expect(block).toHaveTextContent('Правило сужения не задано')
    expect(block).toHaveTextContent('СОЭП этапа 6')
    expect(await screen.findByText('Все фазы допустимы')).toBeInTheDocument()
    expect(screen.getByText('Уровень 3 – потеря связи: нет правила сужения ПУЭ')).toBeInTheDocument()
  })

  it('требует обоснование и уровень связи при добавлении требования', async () => {
    getMock.mockImplementation(async (path: string) => {
      if (path.endsWith('/stage7/requirements')) return []
      if (path.endsWith('/stage7/comm-check')) return { ...check, ok: true, gaps: [], messages: [] }
      if (path.endsWith('/stage3/phases')) return []
      throw new Error(`Неожиданный запрос ${path}`)
    })
    renderWithClient(<RequirementsTab projectId={10} canEdit />)
    await userEvent.click(await screen.findByRole('button', { name: /Добавить требование/ }))
    await userEvent.selectOptions(await screen.findByLabelText(/Группа/, { selector: '#requirement-group' }), 'communication')
    await userEvent.type(screen.getByLabelText(/^Требование/), 'Вход в КУ запрещён')
    await userEvent.click(screen.getByRole('button', { name: 'Сохранить требование' }))
    expect(await screen.findByText(/Укажите обоснование/)).toBeInTheDocument()
    expect(screen.getByText(/выберите уровень качества связи/)).toBeInTheDocument()
    expect(postMock).not.toHaveBeenCalled()
  })
})
