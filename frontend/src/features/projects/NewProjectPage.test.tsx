import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NewProjectPage } from './NewProjectPage'
import type { TransportProfile } from '@/types'

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: apiMocks }
})

const profiles: TransportProfile[] = [
  {
    id: 2,
    code: 'sea',
    name: 'Морской транспорт',
    description: 'Профиль морского транспорта',
    is_builtin: true,
    config: {},
  },
  {
    id: 3,
    code: 'railway',
    name: 'Железнодорожный транспорт',
    description: 'Профиль железной дороги',
    is_builtin: true,
    config: {},
  },
]

const projectResponse = {
  id: 42,
  name: 'Новый проект',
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

const classificationResponse = {
  id: 7,
  project_id: 42,
  name: 'Новый проект',
  transport_profile_id: 2,
  transport_profile_code: 'sea',
  transport_profile_name: 'Морской транспорт',
  version: '1.0.0',
  status: 'draft',
  extension_rule: null,
  parameters_count: 0,
  parameters: [],
  pending_changes: true,
  created_at: '2026-01-01T10:00:00',
  updated_at: '2026-01-01T10:00:00',
  published_at: null,
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/projects/new']}>
        <Routes>
          <Route path="/projects/new" element={<NewProjectPage />} />
          <Route
            path="/projects/:projectId/classification"
            element={<div>Страница классификации</div>}
          />
          <Route path="/projects/:projectId" element={<div>Обзор проекта</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function fillStep1(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('Морской транспорт')
  await user.type(screen.getByLabelText('Название проекта'), 'Новый проект')
  await user.click(screen.getByRole('button', { name: /Далее/ }))
  await screen.findByText('Шаг 2 из 2')
}

describe('NewProjectPage', () => {
  beforeEach(() => {
    apiMocks.get.mockReset()
    apiMocks.post.mockReset()
    apiMocks.get.mockResolvedValue(profiles)
  })

  it('создаёт проект и классификацию из шаблона вида транспорта', async () => {
    apiMocks.post.mockImplementation((path: string) => {
      if (path === '/projects') return Promise.resolve(projectResponse)
      if (path === '/projects/42/classifications') return Promise.resolve(classificationResponse)
      return Promise.reject(new Error(`unexpected ${path}`))
    })
    const user = userEvent.setup()
    renderPage()
    await fillStep1(user)

    expect(screen.getByRole('radiogroup', { name: 'Способ создания классификации' })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Из шаблона вида транспорта/ }))
    await user.click(screen.getByRole('button', { name: /Создать проект и классификацию/ }))

    expect(await screen.findByText('Страница классификации')).toBeInTheDocument()
    expect(apiMocks.post).toHaveBeenCalledTimes(2)
    expect(apiMocks.post.mock.calls[0][0]).toBe('/projects')
    expect(apiMocks.post.mock.calls[0][1]).toMatchObject({
      name: 'Новый проект',
      transport_profile_id: 2,
    })
    expect(apiMocks.post.mock.calls[1][0]).toBe('/projects/42/classifications')
    expect(apiMocks.post.mock.calls[1][1]).toMatchObject({ mode: 'template', name: 'Новый проект' })
  })

  it('создаёт проект без классификации при выборе «Создать позже»', async () => {
    apiMocks.post.mockResolvedValue(projectResponse)
    const user = userEvent.setup()
    renderPage()
    await fillStep1(user)

    await user.click(screen.getByRole('radio', { name: /Создать позже/ }))
    await user.click(screen.getByRole('button', { name: 'Создать проект' }))

    expect(await screen.findByText('Обзор проекта')).toBeInTheDocument()
    expect(apiMocks.post).toHaveBeenCalledTimes(1)
    expect(apiMocks.post.mock.calls[0][0]).toBe('/projects')
  })

  it('показывает ошибку классификации, сохраняет данные и позволяет повторить', async () => {
    let classificationAttempts = 0
    apiMocks.post.mockImplementation((path: string) => {
      if (path === '/projects') return Promise.resolve(projectResponse)
      if (path === '/projects/42/classifications') {
        classificationAttempts += 1
        if (classificationAttempts === 1) {
          return Promise.reject(new Error('Не удалось создать классификацию'))
        }
        return Promise.resolve(classificationResponse)
      }
      return Promise.reject(new Error(`unexpected ${path}`))
    })
    const user = userEvent.setup()
    renderPage()
    await fillStep1(user)

    await user.click(screen.getByRole('radio', { name: /Пустая/ }))
    await user.click(screen.getByRole('button', { name: /Создать проект и классификацию/ }))

    expect(
      await screen.findByText('Проект создан, но классификация не создана'),
    ).toBeInTheDocument()
    expect(screen.getByText('Шаг 2 из 2')).toBeInTheDocument()
    expect(apiMocks.post).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: 'Повторить создание классификации' }))
    expect(await screen.findByText('Страница классификации')).toBeInTheDocument()
    await waitFor(() => expect(apiMocks.post).toHaveBeenCalledTimes(3))
    expect(apiMocks.post.mock.calls[2][0]).toBe('/projects/42/classifications')
    expect(apiMocks.post.mock.calls[2][1]).toMatchObject({ mode: 'empty' })
  })
})
