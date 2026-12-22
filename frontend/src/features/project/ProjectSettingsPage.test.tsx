import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectSettingsPage } from '@/features/project/ProjectSettingsPage'
import type {
  ProjectDetail,
  ProjectSettingsResponse,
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

const profile: TransportProfile = {
  id: 2,
  code: 'railway',
  name: 'Железнодорожный транспорт',
  description: 'Профиль железной дороги',
  is_builtin: true,
  config: {
    terms: { trip: 'поездка', vehicle: 'поезд' },
    defaults: { confidence_level: 0.95, experts_min: 5 },
  },
}

const settings: ProjectSettingsResponse = {
  defaults: { confidence_level: 0.95, experts_min: 5 },
  effective: { confidence_level: 0.95, experts_min: 5 },
}

function makeProject(role: ProjectDetail['role'] = 'owner'): ProjectDetail {
  return {
    id: 1,
    name: 'Проект',
    description: '',
    transport_profile_id: profile.id,
    transport_profile_code: profile.code,
    transport_profile_name: profile.name,
    owner_id: 1,
    role,
    status: 'active',
    created_at: '2026-01-01T10:00:00',
    updated_at: '2026-01-01T10:00:00',
    terminology_overrides: {},
    settings: {},
    members: [
      {
        id: 1,
        user_id: 1,
        email: 'owner@example.com',
        full_name: 'Владелец',
        role: 'owner',
      },
      {
        id: 2,
        user_id: 2,
        email: 'analyst@example.com',
        full_name: 'Аналитик',
        role: 'analyst',
      },
    ],
  }
}

function renderPage(project: ProjectDetail) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  function Layout() {
    return <Outlet context={{ project }} />
  }
  const router = createMemoryRouter(
    [
      {
        path: '/projects/:projectId',
        element: <Layout />,
        children: [{ path: 'settings', element: <ProjectSettingsPage /> }],
      },
    ],
    { initialEntries: ['/projects/1/settings'] },
  )
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('ProjectSettingsPage', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
    apiMocks.post.mockReset()
    apiMocks.patch.mockReset()
    apiMocks.delete.mockReset()
    apiMocks.get.mockImplementation(async (path: string) => {
      if (path === '/transport-profiles') return [profile]
      if (path === '/projects/1/settings') return settings
      throw new Error(`Неожиданный путь: ${path}`)
    })
    apiMocks.patch.mockResolvedValue(makeProject())
    apiMocks.post.mockResolvedValue({
      id: 3,
      user_id: 3,
      email: 'new@example.com',
      full_name: 'Новый участник',
      role: 'expert',
    })
    apiMocks.delete.mockResolvedValue(undefined)
  })

  it('сохраняет переопределение термина проекта', async () => {
    const user = userEvent.setup()
    renderPage(makeProject())

    const input = await screen.findByLabelText('Переопределение термина Единица эксплуатации')
    await user.type(input, 'переход')
    await user.click(screen.getByRole('button', { name: 'Сохранить терминологию' }))

    await waitFor(() =>
      expect(apiMocks.patch).toHaveBeenCalledWith('/projects/1', {
        terminology_overrides: { trip: 'переход' },
      }),
    )
  })

  it('сохраняет изменённый параметр процедур', async () => {
    const user = userEvent.setup()
    renderPage(makeProject())

    await user.click(screen.getByRole('tab', { name: 'Параметры процедур' }))
    const input = await screen.findByLabelText('Доверительная вероятность')
    await user.clear(input)
    await user.type(input, '0.99')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() =>
      expect(apiMocks.patch).toHaveBeenCalledWith('/projects/1', {
        settings: { confidence_level: 0.99 },
      }),
    )
  })

  it('добавляет участника и запрещает удаление владельца', async () => {
    const user = userEvent.setup()
    renderPage(makeProject())

    await user.click(screen.getByRole('tab', { name: 'Участники' }))
    await user.type(screen.getByLabelText('Email участника'), 'new@example.com')
    await user.selectOptions(screen.getByLabelText('Роль'), 'expert')
    await user.click(screen.getByRole('button', { name: 'Добавить' }))

    await waitFor(() =>
      expect(apiMocks.post).toHaveBeenCalledWith('/projects/1/members', {
        email: 'new@example.com',
        role: 'expert',
      }),
    )
    expect(screen.getByRole('button', { name: 'Удалить участника Владелец' })).toBeDisabled()
  })

  it('сохраняет название и описание проекта', async () => {
    const user = userEvent.setup()
    renderPage({ ...makeProject(), description: 'Старое описание' })

    const nameInput = await screen.findByLabelText('Название проекта')
    const descriptionInput = screen.getByLabelText('Описание')
    await user.clear(nameInput)
    await user.type(nameInput, 'Новый проект')
    await user.clear(descriptionInput)
    await user.type(descriptionInput, 'Описание районов эксплуатации')
    await user.click(screen.getByRole('button', { name: 'Сохранить основную информацию' }))

    await waitFor(() =>
      expect(apiMocks.patch).toHaveBeenCalledWith('/projects/1', {
        name: 'Новый проект',
        description: 'Описание районов эксплуатации',
      }),
    )
  })

  it('блокирует редактирование для роли без прав', async () => {
    renderPage(makeProject('analyst'))

    expect(await screen.findByText('Только просмотр')).toBeInTheDocument()
    expect(await screen.findByLabelText('Название проекта')).toBeDisabled()
    expect(screen.getByLabelText('Описание')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Сохранить основную информацию' })).toBeDisabled()
    expect(
      await screen.findByLabelText('Переопределение термина Единица эксплуатации'),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Сохранить терминологию' })).toBeDisabled()
  })
})
