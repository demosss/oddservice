import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { UsersPage } from '@/features/users/UsersPage'
import { ApiError } from '@/lib/api'
import type { User } from '@/types'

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

const adminUser: User = {
  id: 1,
  email: 'admin@example.com',
  full_name: 'Администратор',
  global_role: 'admin',
  is_active: true,
  created_at: '2026-01-01T10:00:00',
}

const regularUser: User = {
  id: 2,
  email: 'user@example.com',
  full_name: 'Иван Иванов',
  global_role: 'user',
  is_active: true,
  created_at: '2026-01-02T12:30:00',
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('UsersPage', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
    apiMocks.post.mockReset()
    apiMocks.patch.mockReset()
    apiMocks.delete.mockReset()
    authState.user = { ...adminUser }
    apiMocks.get.mockResolvedValue([adminUser, regularUser])
  })

  it('показывает пользователей и кнопку добавления для администратора', async () => {
    renderPage()

    expect(await screen.findByText('Иван Иванов')).toBeInTheDocument()
    expect(screen.getByText('user@example.com')).toBeInTheDocument()
    expect(screen.getByText('Пользователь')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Добавить пользователя' })).toBeInTheDocument()
  })

  it('создаёт пользователя по имени и email без поля пароля', async () => {
    const user = userEvent.setup()
    apiMocks.post.mockResolvedValue({
      ...regularUser,
      id: 3,
      email: 'petr@example.com',
      full_name: 'Пётр Петров',
      created_at: '2026-01-03T09:00:00',
    })
    renderPage()

    await screen.findByText('Иван Иванов')
    await user.click(screen.getByRole('button', { name: 'Добавить пользователя' }))
    expect(screen.getByRole('heading', { name: 'Новый пользователь' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/пароль/i)).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(/Имя и фамилия/), 'Пётр Петров')
    await user.type(screen.getByLabelText(/Email/), 'petr@example.com')
    await user.click(screen.getByRole('button', { name: 'Создать пользователя' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith('/users', {
        full_name: 'Пётр Петров',
        email: 'petr@example.com',
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Новый пользователь' })).not.toBeInTheDocument(),
    )
  })

  it('проверяет имя и email до отправки запроса', async () => {
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Иван Иванов')
    await user.click(screen.getByRole('button', { name: 'Добавить пользователя' }))
    await user.type(screen.getByLabelText(/Имя и фамилия/), 'А')
    await user.type(screen.getByLabelText(/Email/), 'bad')
    await user.click(screen.getByRole('button', { name: 'Создать пользователя' }))

    expect(await screen.findByText('Укажите имя (не менее 2 символов)')).toBeInTheDocument()
    expect(screen.getByText('Введите корректный email')).toBeInTheDocument()
    expect(apiMocks.post).not.toHaveBeenCalled()
  })

  it('показывает ошибку сервера, если письмо не отправлено', async () => {
    const user = userEvent.setup()
    apiMocks.post.mockRejectedValue(
      new ApiError(503, 'Не удалось отправить регистрационные данные на указанную почту.'),
    )
    renderPage()

    await screen.findByText('Иван Иванов')
    await user.click(screen.getByRole('button', { name: 'Добавить пользователя' }))
    await user.type(screen.getByLabelText(/Имя и фамилия/), 'Пётр Петров')
    await user.type(screen.getByLabelText(/Email/), 'petr@example.com')
    await user.click(screen.getByRole('button', { name: 'Создать пользователя' }))

    expect(
      await screen.findByText('Не удалось отправить регистрационные данные на указанную почту.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Новый пользователь' })).toBeInTheDocument()
  })

  it('закрывает доступ обычному пользователю', async () => {
    authState.user = { ...regularUser }
    renderPage()

    expect(await screen.findByText('Недостаточно прав')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Добавить пользователя' })).not.toBeInTheDocument()
    expect(apiMocks.get).not.toHaveBeenCalled()
  })
})
