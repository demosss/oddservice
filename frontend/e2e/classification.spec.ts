import { expect, test } from '@playwright/test'

import { createProjectViaUi, login } from './helpers'

test.describe('Классификация параметров', () => {
  test('добавление параметра и публикация версии', async ({ page }) => {
    await login(page)
    await createProjectViaUi(page, `Классификация E2E ${Date.now()}`, {
      profileName: 'Железнодорожный транспорт',
      mode: 'empty',
    })

    await page.getByRole('button', { name: 'Добавить слой' }).first().click()
    await expect(page).toHaveURL(/\/classification\/parameters\/new/)
    await page.getByLabel(/^Идентификатор/).fill('C1')
    await page.getByLabel(/^Название/).fill('Внешняя среда и погода')
    await page.getByRole('button', { name: 'Сохранить' }).click()
    await expect(page).toHaveURL(/\/classification\?classification=\d+$/)

    await page.getByRole('button', { name: 'Добавить параметр в классификацию' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    await dialog.getByLabel('Идентификатор').fill('C1.visibility_m')
    await dialog.getByLabel(/^Название/).fill('Видимость')
    await dialog.getByLabel('Слой').selectOption('C1')
    await dialog.getByLabel('Тип параметра').selectOption('num')
    await dialog.getByLabel('Единица измерения').fill('м')
    await dialog.getByLabel('Способ задания').selectOption('restrictive')
    await dialog.getByLabel('Минимальное значение').fill('0')
    await dialog.getByLabel('Максимальное значение').fill('1000')
    await dialog.getByLabel('Причина добавления').fill('Требование методики E2E')
    await dialog.getByRole('button', { name: 'Добавить параметр' }).click()

    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Развернуть C1' }).click()
    await expect(page.getByText('C1.visibility_m').first()).toBeVisible()
    await expect(page.getByText('Параметров: 2')).toBeVisible()

    await page.getByRole('button', { name: 'Опубликовать' }).first().click()
    const publishDialog = page.getByRole('dialog')
    await publishDialog.getByLabel('Примечание к версии').fill('Добавлен параметр видимости')
    await publishDialog.getByRole('button', { name: 'Опубликовать' }).click()
    await expect(publishDialog).toBeHidden()

    await expect(page.getByText('v1.0.0').first()).toBeVisible()
    await expect(page.getByText('Опубликована').first()).toBeVisible()

    await page.getByRole('button', { name: /^C1\.visibility_m Видимость/ }).click()
    await expect(page).toHaveURL(/\/classification\/parameters\/\d+/)
    await page.getByRole('button', { name: 'Удалить параметр' }).click()
    const deleteDialog = page.getByRole('dialog')
    await expect(deleteDialog.getByText('Удалить параметр C1.visibility_m?')).toBeVisible()
    await deleteDialog.getByRole('button', { name: 'Удалить', exact: true }).click()
    await expect(page).toHaveURL(/\/classification\?classification=\d+$/)
    await expect(page.getByText('C1.visibility_m')).toHaveCount(0)
    await expect(page.getByText('Параметров: 1')).toBeVisible()
  })
})
