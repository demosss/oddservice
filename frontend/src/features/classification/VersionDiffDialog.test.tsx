import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { VersionDiffDialog } from '@/features/classification/VersionDiffDialog'
import type { ClassificationDiff } from '@/types'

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

const diff: ClassificationDiff = {
  from_version: '1.0.0',
  to_version: '1.1.0',
  added: [{ code: 'C1.ice', name: 'Наличие льда' }],
  removed: [{ code: 'C1.old', name: 'Старый параметр' }],
  changed: [
    {
      code: 'C1.visibility_m',
      name: 'Дальность видимости',
      fields: {
        unit: { from: 'м', to: 'км' },
        value_domain: {
          from: { min: 0, max: 10000 },
          to: { min: 0, max: 5000 },
        },
      },
    },
  ],
  change_kind: 'minor',
}

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <VersionDiffDialog
        open
        onOpenChange={() => undefined}
        classificationId={10}
        fromVersion="1.0.0"
        toVersion="1.1.0"
      />
    </QueryClientProvider>,
  )
}

describe('VersionDiffDialog', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
  })

  it('показывает добавленные, удалённые и изменённые параметры', async () => {
    apiMocks.get.mockResolvedValue(diff)
    renderDialog()

    expect(await screen.findByText('Сравнение версий')).toBeInTheDocument()
    await waitFor(() =>
      expect(apiMocks.get).toHaveBeenCalledWith(
        '/classifications/10/diff?from=1.0.0&to=1.1.0',
      ),
    )

    const added = await screen.findByTestId('diff-added')
    expect(within(added).getByText('C1.ice')).toBeInTheDocument()
    expect(within(added).getByText('Наличие льда')).toBeInTheDocument()
    expect(within(added).getByText('Добавлен')).toBeInTheDocument()

    const removed = screen.getByTestId('diff-removed')
    expect(within(removed).getByText('C1.old')).toBeInTheDocument()
    expect(within(removed).getByText('Удалён')).toBeInTheDocument()

    const changed = screen.getByTestId('diff-changed')
    expect(within(changed).getAllByText('C1.visibility_m').length).toBeGreaterThan(0)
    expect(within(changed).getAllByText('Дальность видимости').length).toBeGreaterThan(0)
    expect(within(changed).getByText('Единица измерения')).toBeInTheDocument()
    expect(within(changed).getByText('м')).toBeInTheDocument()
    expect(within(changed).getByText('км')).toBeInTheDocument()
    expect(within(changed).getByText('Область значений')).toBeInTheDocument()
    expect(within(changed).getByText('{"min":0,"max":10000}')).toBeInTheDocument()
    expect(within(changed).getByText('{"min":0,"max":5000}')).toBeInTheDocument()
    expect(screen.getByText('Средняя версия')).toBeInTheDocument()
  })

  it('показывает ошибку загрузки сравнения', async () => {
    apiMocks.get.mockRejectedValue(new Error('Сбой сети'))
    renderDialog()

    expect(await screen.findByText('Не удалось сравнить версии')).toBeInTheDocument()
    expect(
      screen.getByText('Проверьте соединение с сервером и повторите попытку.'),
    ).toBeInTheDocument()
  })
})
