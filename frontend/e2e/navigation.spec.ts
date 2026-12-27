import { expect, test } from '@playwright/test'

import { createProjectViaUi, login } from './helpers'

test.describe('Навигация упрощённого сценария', () => {
  test('пять этапов открываются из боковой панели', async ({ page }) => {
    await login(page)
    const project = await createProjectViaUi(page, `Навигация E2E ${Date.now()}`, {
      profileName: 'Железнодорожный транспорт',
      mode: 'later',
    })

    await page.goto(`/projects/${project.id}`)
    const steps = [
      { path: 'classification', link: 'Классификация', heading: 'Этап 1. Классификация параметров' },
      { path: 'phases', link: 'Фазы рейса', heading: 'Шаг 2. Фазы рейса' },
      { path: 'systems', link: 'Системы и функции', heading: 'Шаг 3. Системы и функции' },
      { path: 'boundaries', link: 'Граничные значения', heading: 'Шаг 4. Граничные значения' },
      { path: 'dataset', link: 'Требования к датасету', heading: 'Этап 5. Требования к датасету' },
    ]
    for (const step of steps) {
      await page.locator(`aside nav a[href="/projects/${project.id}/${step.path}"]`).first().click()
      await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/${step.path}$`))
      await expect(page.getByRole('heading', { level: 1, name: step.heading })).toBeVisible()
    }
    await expect(page.locator('aside nav a[href*="/stages/"]')).toHaveCount(0)
  })
})
