import { expect, test } from '@playwright/test'

import { createProjectViaUi, login } from './helpers'

test.describe('Упрощённый сквозной сценарий', () => {
  test('классификация, фаза, функция, четыре границы и экспорт', async ({ page }) => {
    await login(page)
    const project = await createProjectViaUi(page, `Упрощённый сценарий ${Date.now()}`, {
      profileName: 'Железнодорожный транспорт',
      mode: 'empty',
    })
    const classificationsResponse = await page.request.get(`/api/v1/projects/${project.id}/classifications`)
    expect(classificationsResponse.status()).toBe(200)
    const classifications = (await classificationsResponse.json()) as { id: number }[]
    const classificationId = classifications[0].id
    const layerResponse = await page.request.post(`/api/v1/classifications/${classificationId}/parameters`, {
      data: { code: 'C1', layer_code: 'C1', level: 0, name: 'Параметры движения', data_type: 'layer', value_domain: {} },
    })
    expect(layerResponse.status()).toBe(201)
    const parameterResponse = await page.request.post(`/api/v1/classifications/${classificationId}/parameters`, {
      data: {
        code: 'v',
        layer_code: 'C1',
        level: 1,
        name: 'Скорость',
        data_type: 'num',
        unit: 'м/с',
        value_domain: { min: 0, max: 100 },
        assignment_method: 'restrictive',
      },
    })
    expect(parameterResponse.status()).toBe(201)

    await page.goto(`/projects/${project.id}/phases`)
    await page.getByRole('button', { name: 'Добавить фазу' }).click()
    await page.getByLabel(/^Наименование/).fill('Движение по маршруту')
    await page.getByLabel('Состав задач').fill('Управление движением')
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect(page.getByText('Движение по маршруту', { exact: true })).toBeVisible()

    await page.goto(`/projects/${project.id}/systems`)
    await page.getByRole('button', { name: 'Добавить систему' }).click()
    await page.getByLabel(/^Наименование/).fill('Система управления движением')
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await page.getByRole('button', { name: 'Добавить функцию' }).click()
    await page.getByLabel('Наименование функции').fill('Управление скоростью')
    await page.getByLabel(/Ф-01 — Движение по маршруту/).check()
    await page.getByLabel(/v — Скорость/).check()
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect(page.getByText('Управление скоростью', { exact: true })).toBeVisible()

    await page.goto(`/projects/${project.id}/boundaries`)
    const row = page.getByRole('row').filter({ hasText: 'Управление скоростью' })
    await expect(row).toBeVisible()
    const values = [20, 18, 15, 16]
    for (let index = 0; index < values.length; index += 1) {
      await row.getByRole('button', { name: 'Заполнить' }).first().click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel(/^Граничное значение/).fill(String(values[index]))
      await dialog.getByLabel(/^Основание/).fill(`Исходные данные ${index + 1}`)
      await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
      await expect(dialog).toBeHidden()
    }
    await expect(row.locator('p.font-semibold')).toHaveText('15')
    await expect(row.getByText('Готово', { exact: true })).toBeVisible()
    await expect(row.getByText('k*: Технический', { exact: true })).toBeVisible()

    await page.goto(`/projects/${project.id}/export`)
    const jsonDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Скачать JSON' }).click()
    expect((await jsonDownload).suggestedFilename()).toBe(`project_${project.id}_oep.json`)
    const csvDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Скачать CSV' }).click()
    expect((await csvDownload).suggestedFilename()).toBe(`project_${project.id}_boundaries.csv`)
  })
})
