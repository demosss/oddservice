import { expect, test } from '@playwright/test'

import { createProjectViaUi, login } from './helpers'

test.describe('Навигация по этапам', () => {
  test('все этапы 1–10 открываются из боковой панели', async ({ page }) => {
    await login(page)
    const project = await createProjectViaUi(page, `Навигация E2E ${Date.now()}`, {
      profileName: 'Железнодорожный транспорт',
      mode: 'later',
    })

    await page.goto(`/projects/${project.id}`)
    for (let stage = 1; stage <= 10; stage += 1) {
      await page.locator(`aside nav a[href="/projects/${project.id}/stages/${stage}"]`).click()
      await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/stages/${stage}$`))
      await expect(
        page.getByRole('heading', { level: 1, name: new RegExp(`^Этап ${stage}\\.`) }),
      ).toBeVisible()
    }
  })
})
