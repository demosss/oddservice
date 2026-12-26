import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

import { login } from './helpers'

function seriousViolations(results: Awaited<ReturnType<AxeBuilder['analyze']>>) {
  return results.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  )
}

test.describe('Доступность', () => {
  test('страница входа без нарушений critical и serious', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('heading', { level: 1, name: 'Вход' })).toBeVisible()
    const results = await new AxeBuilder({ page }).analyze()
    const violations = seriousViolations(results)
    expect(
      violations.map((item) => `${item.id}: ${item.help}`),
    ).toEqual([])
  })

  test('страница проектов после входа без нарушений critical и serious', async ({ page }) => {
    await login(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Проекты' })).toBeVisible()
    const results = await new AxeBuilder({ page }).analyze()
    const violations = seriousViolations(results)
    expect(
      violations.map((item) => `${item.id}: ${item.help}`),
    ).toEqual([])
  })
})
