import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ChecklistTab } from '@/features/stage1/ChecklistTab'
import type { Checklist, Stage1Kappa } from '@/types'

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

const checklist: Checklist = {
  id: 7,
  classification_id: 10,
  project_id: 1,
  title: 'Проверка внешней среды',
  source: 'Опрос практиков',
  sort_order: 1,
  created_at: '2026-01-01T10:00:00',
  items: [
    {
      id: 70,
      checklist_id: 7,
      number: 1,
      text: 'Ограниченная видимость',
      answer: null,
      parameter_code: null,
      justification: null,
      expert: null,
      updated_at: '2026-01-01T10:00:00',
    },
  ],
}

const exportPayload = {
  format: 'oep.checklist',
  format_version: 1,
  checklist: { title: checklist.title, source: checklist.source },
  items: [
    {
      number: 1,
      text: 'Ограниченная видимость',
      answer: null,
      parameter_code: null,
      justification: null,
      expert: null,
    },
  ],
}

const kappa: Stage1Kappa = {
  checklists: 1,
  checklists_min: 1,
  items: 1,
  total: 1,
  accepted: 0,
  kappa: 0,
  complete: false,
}

function renderTab() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <ChecklistTab
        projectId={1}
        classificationId={10}
        kappa={kappa}
        canEdit
        onChanged={vi.fn()}
      />
    </QueryClientProvider>,
  )
}

describe('ChecklistTab JSON', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    apiMocks.get.mockReset()
    apiMocks.post.mockReset()
    apiMocks.patch.mockReset()
    apiMocks.delete.mockReset()
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/classifications/10/checklists') return [checklist]
      if (path === '/classifications/10/parameters') return []
      if (path === '/checklists/7/export') return exportPayload
      throw new Error(`Неожиданный путь: ${path}`)
    })
    apiMocks.post.mockResolvedValue({ ...checklist, id: 8 })
    URL.createObjectURL = vi.fn().mockReturnValue('blob:checklist')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  })

  function makeJsonFile(contents: string, name: string) {
    const file = new File([contents], name, { type: 'application/json' })
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(contents) })
    return file
  }

  it('сохраняет выбранный список и загружает JSON как новый список', async () => {
    const user = userEvent.setup()
    renderTab()

    await user.click(await screen.findByRole('button', { name: 'Сохранить JSON' }))
    await waitFor(() => expect(apiMocks.get).toHaveBeenCalledWith('/checklists/7/export'))
    expect(URL.createObjectURL).toHaveBeenCalledOnce()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:checklist')

    const file = makeJsonFile(JSON.stringify(exportPayload), 'checklist.json')
    await user.upload(screen.getByLabelText('Файл контрольного списка JSON'), file)

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith(
        '/classifications/10/checklists/import',
        exportPayload,
      ),
    )
  })

  it('не отправляет повреждённый JSON и показывает ошибку', async () => {
    const user = userEvent.setup()
    renderTab()
    await screen.findByRole('button', { name: 'Сохранить JSON' })

    const file = makeJsonFile('{broken', 'broken.json')
    await user.upload(screen.getByLabelText('Файл контрольного списка JSON'), file)

    expect(await screen.findByText('Не удалось прочитать JSON. Проверьте содержимое файла.')).toBeInTheDocument()
    expect(apiMocks.post).not.toHaveBeenCalled()
  })

  it('добавляет пункт с автоматическим номером', async () => {
    const user = userEvent.setup()
    apiMocks.post.mockResolvedValue({ ...checklist.items[0], id: 71, number: 2 })
    renderTab()

    await user.click(await screen.findByRole('button', { name: 'Добавить пункт' }))
    await user.type(await screen.findByLabelText(/Текст пункта/), 'Сильный ветер')
    await user.click(screen.getByRole('button', { name: 'Создать пункт' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith('/checklists/7/items', {
        text: 'Сильный ветер',
      }),
    )
  })

  it('изменяет номер и текст без отправки ответа и привязки', async () => {
    const user = userEvent.setup()
    apiMocks.patch.mockResolvedValue({
      ...checklist.items[0],
      number: 3,
      text: 'Изменённый текст',
    })
    renderTab()

    await user.click(await screen.findByRole('button', { name: 'Изменить пункт 1' }))
    const numberInput = await screen.findByLabelText(/Номер пункта/)
    const textInput = screen.getByLabelText(/Текст пункта/)
    await user.clear(numberInput)
    await user.type(numberInput, '3')
    await user.clear(textInput)
    await user.type(textInput, 'Изменённый текст')
    await user.click(screen.getByRole('button', { name: 'Сохранить изменения' }))

    await waitFor(() =>
      expect(apiMocks.patch).toHaveBeenCalledWith('/checklist-items/70', {
        number: 3,
        text: 'Изменённый текст',
      }),
    )
  })

  it('удаляет пункт после подтверждения', async () => {
    const user = userEvent.setup()
    apiMocks.delete.mockResolvedValue(undefined)
    renderTab()

    await user.click(await screen.findByRole('button', { name: 'Удалить пункт 1' }))
    await user.click(await screen.findByRole('button', { name: 'Удалить' }))

    await waitFor(() => expect(apiMocks.delete).toHaveBeenCalledWith('/checklist-items/70'))
  })
})
