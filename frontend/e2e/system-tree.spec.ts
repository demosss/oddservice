import { expect, test } from '@playwright/test'

import { apiCreateProject, login } from './helpers'

test.describe('Иерархия систем', () => {
  test('подсистема и её функция вложены в родительскую систему', async ({ page, request }) => {
    const project = await apiCreateProject(request, `Иерархия систем ${Date.now()}`)
    const classificationResponse = await request.post(`/api/v1/projects/${project.id}/classifications`, {
      data: { name: 'Классификация', mode: 'empty' },
    })
    const classification = (await classificationResponse.json()) as { id: number }
    await request.post(`/api/v1/classifications/${classification.id}/parameters`, {
      data: { code: 'C1', layer_code: 'C1', level: 0, name: 'Слой', data_type: 'layer', value_domain: {} },
    })
    await request.post(`/api/v1/classifications/${classification.id}/parameters`, {
      data: {
        code: 'v', layer_code: 'C1', level: 1, name: 'Скорость', data_type: 'num', unit: 'м/с',
        value_domain: { min: 0, max: 100 }, assignment_method: 'restrictive',
      },
    })
    const phaseResponse = await request.post(`/api/v1/projects/${project.id}/workflow/phases`, {
      data: { name: 'Движение', phase_order: 1 },
    })
    const phase = (await phaseResponse.json()) as { code: string }
    const parentResponse = await request.post(`/api/v1/projects/${project.id}/workflow/systems`, {
      data: { name: 'Система управления', kind: 'system' },
    })
    const parent = (await parentResponse.json()) as { id: number }
    const childResponse = await request.post(`/api/v1/projects/${project.id}/workflow/systems`, {
      data: { name: 'Навигационная подсистема', kind: 'subsystem', parent_id: parent.id },
    })
    const child = (await childResponse.json()) as { id: number }
    await request.post(`/api/v1/projects/${project.id}/workflow/functions`, {
      data: { system_id: parent.id, name: 'Управление движением', phase_codes: [phase.code], parameter_codes: ['v'] },
    })
    await request.post(`/api/v1/projects/${project.id}/workflow/functions`, {
      data: { system_id: child.id, name: 'Определение положения', phase_codes: [phase.code], parameter_codes: ['v'] },
    })

    await login(page)
    await page.goto(`/projects/${project.id}/systems`)
    const parentNode = page.getByTestId(`system-node-${parent.id}`)
    const childNode = parentNode.getByTestId(`system-node-${child.id}`)
    await expect(parentNode.getByText('Управление движением', { exact: true })).toBeVisible()
    await expect(childNode.getByText('Навигационная подсистема', { exact: true })).toBeVisible()
    await expect(childNode.getByText('Определение положения', { exact: true })).toBeVisible()
    await expect(parentNode.getByText('Подсистемы: 1', { exact: true })).toBeVisible()
  })
})
