import { expect, type APIRequestContext, type Page } from '@playwright/test'

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'e2e-admin@example.com'
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-password-123'

export async function login(
  page: Page,
  email: string = ADMIN_EMAIL,
  password: string = ADMIN_PASSWORD,
): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Пароль').fill(password)
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page).toHaveURL(/\/projects$/)
}

export interface CreatedProject {
  id: number
  name: string
}

export async function createProjectViaUi(
  page: Page,
  name: string,
  options: { profileName?: string; mode?: 'empty' | 'later' } = {},
): Promise<CreatedProject> {
  const profileName = options.profileName ?? 'Железнодорожный транспорт'
  const mode = options.mode ?? 'empty'
  await page.goto('/projects/new')
  await page.getByLabel('Название проекта').fill(name)
  await page.getByText(profileName, { exact: true }).click()
  await page.getByRole('button', { name: 'Далее' }).click()
  if (mode === 'empty') {
    await page.getByRole('radio', { name: /Пустая/ }).click()
    await page.getByRole('button', { name: 'Создать проект и классификацию' }).click()
    await expect(page).toHaveURL(/\/projects\/\d+\/classification$/)
  } else {
    await page.getByRole('radio', { name: /Создать позже/ }).click()
    await page.getByRole('button', { name: 'Создать проект' }).click()
    await expect(page).toHaveURL(/\/projects\/\d+$/)
  }
  const match = page.url().match(/\/projects\/(\d+)/)
  if (!match) throw new Error(`Не удалось определить идентификатор проекта из адреса ${page.url()}`)
  return { id: Number(match[1]), name }
}

export async function apiLogin(request: APIRequestContext): Promise<void> {
  const response = await request.post('/api/v1/auth/login', {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })
  expect(response.status()).toBe(200)
}

export async function apiCreateProject(
  request: APIRequestContext,
  name: string,
  profileCode = 'railway',
): Promise<CreatedProject> {
  await apiLogin(request)
  const profilesResponse = await request.get('/api/v1/transport-profiles')
  expect(profilesResponse.status()).toBe(200)
  const profiles = (await profilesResponse.json()) as { id: number; code: string }[]
  const profile = profiles.find((item) => item.code === profileCode) ?? profiles[0]
  const response = await request.post('/api/v1/projects', {
    data: { name, description: '', transport_profile_id: profile.id },
  })
  expect(response.status()).toBe(201)
  const project = (await response.json()) as { id: number }
  return { id: project.id, name }
}
