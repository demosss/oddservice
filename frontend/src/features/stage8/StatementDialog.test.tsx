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
import { StatementDialog } from '@/features/stage8/StatementDialog'
import type { ConditionParameter } from '@/lib/conditions'
import type { Stage5Pair, Stage8Statement } from '@/types'

const postMock = api.post as unknown as Mock
const patchMock = api.patch as unknown as Mock

const PAIRS = [
  { id: 1, code: 'П-001', function_code: 'ФН-01', phase_code: 'Ф-01' },
  { id: 2, code: 'П-002', function_code: 'ФН-02', phase_code: 'Ф-01' },
] as Stage5Pair[]

const PARAMETERS: ConditionParameter[] = [
  { code: 'C1.visibility_m', name: 'Видимость', data_type: 'num', unit: 'м' },
  { code: 'C1.wind_ms', name: 'Ветер', data_type: 'num', unit: 'м/с' },
]

function saved(overrides: Partial<Stage8Statement> = {}): Stage8Statement {
  return {
    id: 7,
    specification_id: 5,
    pair_id: 1,
    code: 'УТ-001',
    function_code: 'ФН-01',
    phase_code: 'Ф-01',
    kind: 'rejecting',
    kind_label: 'Отвергающее',
    mode: null,
    expression: {
      type: 'comparison',
      parameter_code: 'C1.visibility_m',
      operator: '<',
      value: 500,
    },
    boundary_class: 'жёсткая',
    strategy: 'IV',
    control_method: 'измерение',
    source_ref: { type: 'boundary', code: 'П-001' },
    justification: 'Граница видимости',
    position: 1,
    updated_at: null,
    ...overrides,
  }
}

function renderDialog(editing: Stage8Statement | null = null) {
  const onSaved = vi.fn()
  const onOpenChange = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <StatementDialog
        open
        onOpenChange={onOpenChange}
        projectId={10}
        specId={5}
        editing={editing}
        pairs={PAIRS}
        parameters={PARAMETERS}
        onSaved={onSaved}
      />
    </QueryClientProvider>,
  )
  return { onSaved, onOpenChange }
}

describe('StatementDialog', () => {
  beforeEach(() => {
    postMock.mockReset()
    patchMock.mockReset()
  })

  it('отправляет вид, режим, класс, стратегию и источник нового утверждения', async () => {
    postMock.mockResolvedValue(saved({ kind: 'mode_rule', mode: 'КУ' }))
    const { onSaved } = renderDialog()
    const user = userEvent.setup()

    await user.selectOptions(screen.getByLabelText(/Пара \(функция × фаза\)/), 'ФН-02|Ф-01')
    expect(screen.queryByLabelText(/^Режим/)).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText(/Вид утверждения/), 'mode_rule')
    await user.selectOptions(screen.getByLabelText(/^Режим/), 'КУ')

    await user.click(screen.getByRole('button', { name: 'Добавить условие' }))
    await user.selectOptions(screen.getByLabelText('Оператор'), '>=')
    await user.type(screen.getByLabelText('Значение'), '500')

    await user.selectOptions(screen.getByLabelText('Класс границы'), 'жёсткая')
    await user.click(screen.getByLabelText('IV'))
    await user.click(screen.getByLabelText('II'))
    await user.type(screen.getByLabelText('Способ контроля'), 'измерение')
    await user.selectOptions(screen.getByLabelText('Тип источника обоснования'), 'boundary')
    await user.type(screen.getByLabelText('Код или номер источника'), 'П-002/C1.visibility_m')
    await user.type(screen.getByLabelText('Обоснование'), 'Граница видимости')

    await user.click(screen.getByRole('button', { name: 'Сохранить утверждение' }))

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1))
    const [path, body] = postMock.mock.calls[0]
    expect(path).toBe('/projects/10/stage8/specification/5/statements')
    expect(body).toEqual({
      function_code: 'ФН-02',
      phase_code: 'Ф-01',
      kind: 'mode_rule',
      mode: 'КУ',
      expression: {
        type: 'logical',
        op: 'and',
        args: [
          { type: 'comparison', parameter_code: 'C1.visibility_m', operator: '>=', value: 500 },
        ],
      },
      boundary_class: 'жёсткая',
      strategy: 'II, IV',
      control_method: 'измерение',
      source_ref: { type: 'boundary', code: 'П-002/C1.visibility_m' },
      justification: 'Граница видимости',
    })
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })

  it('не отправляет форму с незаполненным выражением и неполным источником', async () => {
    renderDialog()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Сохранить утверждение' }))
    expect(screen.getByText('Заполните выражение утверждения полностью')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Тип источника обоснования'), 'event')
    await user.click(screen.getByRole('button', { name: 'Сохранить утверждение' }))
    expect(screen.getByText('Укажите код или номер источника обоснования')).toBeInTheDocument()
    expect(postMock).not.toHaveBeenCalled()
  })

  it('отправляет номер источника числом и пустой источник как null', async () => {
    postMock.mockResolvedValue(saved())
    renderDialog()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Добавить условие' }))
    await user.type(screen.getByLabelText('Значение'), '700')
    await user.click(screen.getByRole('button', { name: 'Сохранить утверждение' }))
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1))
    expect(postMock.mock.calls[0][1].source_ref).toBeNull()
    expect(postMock.mock.calls[0][1].kind).toBe('rejecting')
    expect(postMock.mock.calls[0][1].mode).toBeNull()

    postMock.mockClear()
    await user.selectOptions(screen.getByLabelText('Тип источника обоснования'), 'requirement')
    await user.type(screen.getByLabelText('Код или номер источника'), '12')
    await user.click(screen.getByRole('button', { name: 'Сохранить утверждение' }))
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1))
    expect(postMock.mock.calls[0][1].source_ref).toEqual({ type: 'requirement', id: 12 })
  })

  it('заполняет форму редактируемым утверждением и сохраняет через PATCH', async () => {
    patchMock.mockResolvedValue(saved({ boundary_class: 'оценочная' }))
    const { onSaved } = renderDialog(saved())
    const user = userEvent.setup()

    expect(screen.getByText('Редактирование УТ-001')).toBeInTheDocument()
    expect(screen.getByLabelText(/Вид утверждения/)).toHaveValue('rejecting')
    expect(screen.getByLabelText('Класс границы')).toHaveValue('жёсткая')
    expect(screen.getByLabelText('IV')).toBeChecked()
    expect(screen.getByLabelText('I')).not.toBeChecked()
    expect(screen.getByLabelText('Тип источника обоснования')).toHaveValue('boundary')
    expect(screen.getByLabelText('Код или номер источника')).toHaveValue('П-001')

    await user.selectOptions(screen.getByLabelText('Класс границы'), 'оценочная')
    await user.click(screen.getByRole('button', { name: 'Сохранить утверждение' }))

    await waitFor(() => expect(patchMock).toHaveBeenCalledTimes(1))
    const [path, body] = patchMock.mock.calls[0]
    expect(path).toBe('/projects/10/stage8/spec-statements/7')
    expect(body.boundary_class).toBe('оценочная')
    expect(body.strategy).toBe('IV')
    expect(body.source_ref).toEqual({ type: 'boundary', code: 'П-001' })
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })

  it('показывает ошибку сервера и не закрывает форму', async () => {
    const { ApiError } = await import('@/lib/api')
    postMock.mockRejectedValue(new ApiError(422, 'Параметр отсутствует в онтологии.'))
    const { onSaved } = renderDialog()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Добавить условие' }))
    await user.type(screen.getByLabelText('Значение'), '10')
    await user.click(screen.getByRole('button', { name: 'Сохранить утверждение' }))

    expect(await screen.findByText('Параметр отсутствует в онтологии.')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
  })
})
