import { expect, test } from '@playwright/test'

import { apiCreateProject, login } from './helpers'

test.describe('Требования к датасету', () => {
  test('RGB-шаблон, YAML, исключение ситуации, матрицы и XLSX', async ({ page, request }) => {
    const project = await apiCreateProject(request, `Датасет E2E ${Date.now()}`)
    const classificationResponse = await request.post(`/api/v1/projects/${project.id}/classifications`, {
      data: { name: 'Классификация RGB', mode: 'empty' },
    })
    expect(classificationResponse.status()).toBe(201)
    const classification = (await classificationResponse.json()) as { id: number }
    const layerResponse = await request.post(`/api/v1/classifications/${classification.id}/parameters`, {
      data: { code: 'C1', layer_code: 'C1', level: 0, name: 'Движение', data_type: 'layer', value_domain: {} },
    })
    expect(layerResponse.status()).toBe(201)
    const parameterResponse = await request.post(`/api/v1/classifications/${classification.id}/parameters`, {
      data: {
        code: 'v', layer_code: 'C1', level: 1, name: 'Скорость', data_type: 'num', unit: 'м/с',
        value_domain: { min: 0, max: 100 }, assignment_method: 'restrictive',
      },
    })
    expect(parameterResponse.status()).toBe(201)
    const phaseResponse = await request.post(`/api/v1/projects/${project.id}/workflow/phases`, {
      data: { name: 'Выполнение целевой задачи', phase_order: 1 },
    })
    expect(phaseResponse.status()).toBe(201)
    const phase = (await phaseResponse.json()) as { code: string }
    const systemResponse = await request.post(`/api/v1/projects/${project.id}/workflow/systems`, {
      data: { name: 'Система технического зрения' },
    })
    expect(systemResponse.status()).toBe(201)
    const system = (await systemResponse.json()) as { id: number }
    const functionResponse = await request.post(`/api/v1/projects/${project.id}/workflow/functions`, {
      data: {
        system_id: system.id,
        name: 'Обнаружение объектов и сегментация водной зоны',
        phase_codes: [phase.code],
        parameter_codes: ['v'],
      },
    })
    expect(functionResponse.status()).toBe(201)
    const func = (await functionResponse.json()) as { id: number }
    const templateResponse = await request.post(
      `/api/v1/projects/${project.id}/workflow/functions/${func.id}/dataset/rgb-template`,
    )
    expect(templateResponse.status()).toBe(200)

    await login(page)
    await page.goto(`/projects/${project.id}/dataset`)
    await expect(page.getByText('1092', { exact: true })).toBeVisible()
    const taxonomyDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: /Скачать листинг 1/ }).click()
    expect((await taxonomyDownload).suggestedFilename()).toContain('_taxonomy.yaml')
    const measurementsDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: /Скачать листинг 2/ }).click()
    expect((await measurementsDownload).suggestedFilename()).toContain('_measurements.yaml')

    await page.getByRole('button', { name: 'Редактировать класс person' }).click()
    await page.getByLabel('Название класса').fill('Человек в воде')
    await page.getByLabel('Допустимая доля пропусков p*').fill('0.01')
    await page.getByLabel('Уровень значимости α').fill('0.05')
    await page.getByLabel('Порядок класса').fill('1')
    await page.getByRole('button', { name: 'Сохранить изменения' }).click()
    await expect(page.getByText('Человек в воде', { exact: true })).toBeVisible()

    await page.getByRole('tab', { name: 'Ситуации', exact: true }).click()
    const firstSituation = page.getByRole('row').filter({ hasText: 'day_no_small' })
    await expect(firstSituation).toBeVisible()
    await firstSituation.getByRole('button', { name: 'Исключить' }).click()
    await page.getByLabel('Обоснование исключения').fill('Проверка ручного исключения E2E')
    await page.getByRole('button', { name: 'Подтвердить' }).click()
    await expect(firstSituation.getByText('Исключена', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Сформировать ситуации' }).click()
    await expect(firstSituation.getByText('Исключена', { exact: true })).toBeVisible()

    await page.getByRole('tab', { name: 'Экземпляры', exact: true }).click()
    await page.getByRole('button', { name: 'Рассчитать требования' }).click()
    const matrixRow = page.getByTestId('dataset-matrix-n_min').getByRole('row').filter({ hasText: 'day_no_medium' })
    await expect(matrixRow.getByRole('cell').first()).toHaveText('368')
    await expect(page.getByTestId('dataset-total-n_min-person')).toHaveText('30544')

    await page.getByRole('tab', { name: 'Итоговые таблицы' }).click()
    const xlsxDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'XLSX, 4 листа' }).click()
    expect((await xlsxDownload).suggestedFilename()).toContain('_dataset.xlsx')
  })
})
