import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { ApiError } from '@/lib/api'
import type { Project } from '@/types'

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: apiMocks }
})

vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: {
      id: 1,
      email: 'admin@example.com',
      full_name: 'Администратор',
      global_role: 'admin',
      is_active: true,
      created_at: '2026-01-01T10:00:00',
    },
    isLoading: false,
    error: null,
    retry: vi.fn(),
    login: vi.fn(),
    changePassword: vi.fn(),
    logout: vi.fn(),
  }),
}))

const project: Project = {
  id: 7,
  name: 'Пилотный проект',
  description: 'Описание проекта',
  transport_profile_id: 1,
  transport_profile_code: 'railway',
  transport_profile_name: 'Железнодорожный транспорт',
  owner_id: 1,
  role: 'owner',
  status: 'active',
  created_at: '2026-01-01T09:00:00',
  updated_at: '2026-01-01T10:00:00',
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ProjectsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ProjectsPage', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
    apiMocks.delete.mockReset()
  })

  it('показывает список проектов', async () => {
    apiMocks.get.mockResolvedValue([project])
    renderPage()
    expect(await screen.findByText('Пилотный проект')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Проекты' })).toBeInTheDocument()
  })

  it('показывает ошибку и повторяет загрузку по кнопке', async () => {
    apiMocks.get
      .mockRejectedValueOnce(new ApiError(503, 'Сервер недоступен'))
      .mockResolvedValueOnce([project])
    renderPage()

    expect(await screen.findByText('Не удалось загрузить проекты')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText('Пилотный проект')).toBeInTheDocument()
    expect(apiMocks.get).toHaveBeenCalledTimes(2)
  })
})
