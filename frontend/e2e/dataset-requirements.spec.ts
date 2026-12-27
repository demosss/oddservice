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

    await login(page)
    await page.goto(`/projects/${project.id}/dataset`)
    await page.getByRole('button', { name: 'Загрузить RGB-шаблон' }).click()
    await expect(page.getByText('1092', { exact: true })).toBeVisible()
    await expect(page.locator('pre').first()).toContainText('TAXONOMY')
    await expect(page.locator('pre').nth(1)).toContainText('COD')
    await expect(page.getByText('person', { exact: true }).first()).toBeVisible()

    await page.getByRole('tab', { name: 'Ситуации', exact: true }).click()
    const firstSituation = page.getByRole('row').filter({ hasText: 'day_none_small' })
    await expect(firstSituation).toBeVisible()
    await firstSituation.getByRole('button', { name: 'Исключить' }).click()
    await page.getByLabel('Обоснование исключения').fill('Проверка ручного исключения E2E')
    await page.getByRole('button', { name: 'Подтвердить' }).click()
    await expect(firstSituation.getByText('Исключена', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Сформировать ситуации' }).click()
    await expect(firstSituation.getByText('Исключена', { exact: true })).toBeVisible()

    await page.getByRole('tab', { name: 'Экземпляры', exact: true }).click()
    await page.getByRole('button', { name: 'Рассчитать требования' }).click()
    const matrixRow = page.getByTestId('dataset-matrix-n_min').getByRole('row').filter({ hasText: 'day_none_medium' })
    await expect(matrixRow.getByRole('cell').first()).toHaveText('368')

    await page.getByRole('tab', { name: 'Итоговые таблицы' }).click()
    const xlsxDownload = page.waitForEvent('download')
    await page.getByRole('button', { name: 'XLSX, 4 листа' }).click()
    expect((await xlsxDownload).suggestedFilename()).toContain('_dataset.xlsx')
  })
})
