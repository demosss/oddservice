import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TransportProfilesPage } from '@/features/transport-profiles/TransportProfilesPage'
import type { TransportProfile } from '@/types'

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}))

const authState = vi.hoisted(() => ({
  user: {
    id: 1,
    email: 'admin@example.com',
    full_name: 'Администратор',
    global_role: 'admin' as 'admin' | 'user',
    is_active: true,
    created_at: '2026-01-01T10:00:00',
  },
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: apiMocks }
})

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: authState.user,
    isLoading: false,
    login: vi.fn(),
    changePassword: vi.fn(),
    logout: vi.fn(),
  }),
}))

const templates = [
  {
    code: 'sea',
    name: 'Морской транспорт',
    description: 'Морской шаблон',
  },
  {
    code: 'custom',
    name: 'Пользовательский вид транспорта',
    description: 'Пользовательский шаблон',
  },
]

const seaProfile: TransportProfile = {
  id: 1,
  code: 'sea',
  name: 'Морской транспорт',
  description: 'Морской профиль',
  is_builtin: false,
  config: { terms: { trip: 'рейс' } },
}

const customProfile: TransportProfile = {
  id: 9,
  code: 'custom_line',
  name: 'Своя линия',
  description: 'Пользовательский профиль',
  is_builtin: false,
  config: { terms: { trip: 'переход' } },
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <TransportProfilesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('TransportProfilesPage', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
    apiMocks.post.mockReset()
    apiMocks.patch.mockReset()
    apiMocks.delete.mockReset()
    authState.user.global_role = 'admin'
    apiMocks.get.mockImplementation((path: string) => {
      if (path === '/transport-profiles/templates') return Promise.resolve(templates)
      return Promise.resolve([seaProfile, customProfile])
    })
    apiMocks.post.mockResolvedValue(customProfile)
  })

  it('показывает виды транспорта с действиями администратора', async () => {
    renderPage()

    expect(await screen.findByText('Своя линия')).toBeInTheDocument()
    expect(screen.getByText('Морской транспорт')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Редактировать' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Удалить' })).toHaveLength(2)
  })

  it('показывает пустой список по умолчанию', async () => {
    apiMocks.get.mockImplementation((path: string) => {
      if (path === '/transport-profiles/templates') return Promise.resolve(templates)
      return Promise.resolve([])
    })
    renderPage()

    expect(await screen.findByText('Виды транспорта не добавлены')).toBeInTheDocument()
  })

  it('создаёт профиль на основе выбранного базового профиля', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Новый профиль' }))
    await user.type(screen.getByLabelText('Название'), 'Скоростная линия')
    await user.type(screen.getByLabelText('Код'), 'high_speed')
    await user.selectOptions(screen.getByLabelText('Базовый профиль'), 'sea')
    await user.click(screen.getByRole('button', { name: 'Создать профиль' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith(
        '/transport-profiles',
        expect.objectContaining({
          name: 'Скоростная линия',
          code: 'high_speed',
          base_code: 'sea',
        }),
      ),
    )
  })

  it('не сохраняет некорректный JSON конфигурации', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click((await screen.findAllByRole('button', { name: 'Редактировать' }))[0])
    const editor = screen.getByLabelText('Конфигурация (JSON)')
    await user.clear(editor)
    await user.type(editor, '{{')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))

    expect(
      await screen.findByText('Некорректный JSON. Проверьте синтаксис перед сохранением.'),
    ).toBeInTheDocument()
    expect(apiMocks.patch).not.toHaveBeenCalled()
  })

  it('показывает отказ в доступе обычному пользователю', async () => {
    authState.user.global_role = 'user'
    renderPage()

    expect(await screen.findByText('Недостаточно прав')).toBeInTheDocument()
    expect(apiMocks.get).not.toHaveBeenCalled()
  })
})
