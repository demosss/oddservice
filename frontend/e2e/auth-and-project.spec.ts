import { expect, test } from '@playwright/test'

import { createProjectViaUi, login } from './helpers'

test.describe('Аутентификация и проект', () => {
  test('вход, создание проекта, термины, выход и повторный вход', async ({ page }) => {
    await login(page)

    const projectName = `Проект E2E ${Date.now()}`
    const project = await createProjectViaUi(page, projectName, {
      profileName: 'Железнодорожный транспорт',
      mode: 'empty',
    })

    await page.goto(`/projects/${project.id}`)
    await expect(page.getByRole('heading', { level: 1, name: projectName })).toBeVisible()
    await expect(page.getByText('Обзор проекта').first()).toBeVisible()

    await page.getByRole('link', { name: 'Настройки проекта' }).click()
    await expect(page.getByText('Терминология проекта')).toBeVisible()
    await expect(page.getByText('поезд').first()).toBeVisible()
    await expect(page.getByText('фаза поездки').first()).toBeVisible()

    await page.getByRole('button', { name: /Администратор E2E/ }).click()
    await page.getByRole('menuitem', { name: 'Выйти' }).click()
    await expect(page).toHaveURL(/\/login$/)

    await login(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Проекты' })).toBeVisible()
    await expect(page.getByText(projectName)).toBeVisible()
  })
})
