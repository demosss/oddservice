import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { RequireAuth } from '@/features/auth/RequireAuth'

const state = vi.hoisted(() => ({
  user: null as { id: number } | null,
  isLoading: false,
  error: null as unknown,
  retry: vi.fn(),
}))

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: state.user,
    isLoading: state.isLoading,
    error: state.error,
    retry: state.retry,
    login: vi.fn(),
    changePassword: vi.fn(),
    logout: vi.fn(),
  }),
}))

function renderRoutes() {
  return render(
    <MemoryRouter initialEntries={['/projects']}>
      <Routes>
        <Route element={<RequireAuth />}>
          <Route path="/projects" element={<p>Содержимое проектов</p>} />
        </Route>
        <Route path="/login" element={<p>Страница входа</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('RequireAuth', () => {
  beforeEach(() => {
    state.user = null
    state.isLoading = false
    state.error = null
    state.retry.mockReset()
  })

  it('показывает ошибку подключения с кнопкой «Повторить»', async () => {
    state.error = new Error('Сервер недоступен')
    renderRoutes()
    expect(screen.getByText('Не удалось подключиться к серверу')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(state.retry).toHaveBeenCalledTimes(1)
  })

  it('перенаправляет неаутентифицированного пользователя на вход', () => {
    renderRoutes()
    expect(screen.getByText('Страница входа')).toBeInTheDocument()
  })

  it('показывает содержимое аутентифицированному пользователю', () => {
    state.user = { id: 1 }
    renderRoutes()
    expect(screen.getByText('Содержимое проектов')).toBeInTheDocument()
  })
})
