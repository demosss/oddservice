import { expect, test } from '@playwright/test'

import { ADMIN_EMAIL, ADMIN_PASSWORD } from './helpers'

test.describe('Поиск и экспорт', () => {
  test('поиск параметра и выгрузка XLSX', async ({ page, request }) => {
    const loginResponse = await request.post('/api/v1/auth/login', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    })
    expect(loginResponse.status()).toBe(200)
    const profilesResponse = await request.get('/api/v1/transport-profiles')
    const profiles = (await profilesResponse.json()) as { id: number; code: string }[]
    const profile = profiles.find((item) => item.code === 'railway') ?? profiles[0]

    const projectResponse = await request.post('/api/v1/projects', {
      data: {
        name: `Поиск E2E ${Date.now()}`,
        description: '',
        transport_profile_id: profile.id,
      },
    })
    expect(projectResponse.status()).toBe(201)
    const projectId = ((await projectResponse.json()) as { id: number }).id

    const classificationResponse = await request.post(
      `/api/v1/projects/${projectId}/classifications`,
      { data: { name: 'Классификация E2E', mode: 'empty' } },
    )
    expect(classificationResponse.status()).toBe(201)
    const classificationId = ((await classificationResponse.json()) as { id: number }).id

    const parameterResponse = await request.post(
      `/api/v1/classifications/${classificationId}/parameters`,
      {
        data: {
          code: 'C1.visibility_m',
          name: 'Видимость',
          layer_code: 'C1',
          level: 1,
          data_type: 'num',
          unit: 'м',
          assignment_method: 'restrictive',
          value_domain: { min: 0, max: 1000 },
          origin_stage: 'manual',
          reason: 'Требование методики E2E',
        },
      },
    )
    expect(parameterResponse.status()).toBe(201)

    await page.goto('/login')
    await page.getByLabel('Email').fill(ADMIN_EMAIL)
    await page.getByLabel('Пароль').fill(ADMIN_PASSWORD)
    await page.getByRole('button', { name: 'Войти' }).click()
    await expect(page).toHaveURL(/\/projects$/)

    await page.goto(`/projects/${projectId}`)
    await page.getByRole('button', { name: 'Поиск по проекту' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Строка поиска').fill('C1.visibility_m')
    await expect(dialog.getByText('C1.visibility_m').first()).toBeVisible()
    await dialog.getByRole('button', { name: /C1\.visibility_m/ }).first().click()
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/classification/parameters/\\d+$`))

    const xlsxResponse = await request.get(
      `/api/v1/projects/${projectId}/export/xlsx?registry=all`,
    )
    expect(xlsxResponse.status()).toBe(200)
    expect(xlsxResponse.headers()['content-type']).toContain('spreadsheetml')

    await page.goto(`/projects/${projectId}/export`)
    await expect(page.getByRole('heading', { level: 1, name: 'Экспорт' })).toBeVisible()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'XLSX все реестры' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toContain('_all.xlsx')
  })
})
