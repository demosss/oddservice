import { expect, test } from '@playwright/test'

import { createProjectViaUi, login } from './helpers'

test.describe('Контрольные списки этапа 1', () => {
  test('добавление, изменение и удаление пункта', async ({ page }) => {
    await login(page)
    const project = await createProjectViaUi(page, `Контрольные списки E2E ${Date.now()}`, {
      profileName: 'Железнодорожный транспорт',
      mode: 'empty',
    })

    await page.goto(`/projects/${project.id}/stages/1`)
    await page.getByRole('tab', { name: 'Контрольные списки' }).click()
    await page.getByLabel(/Название списка/).fill('Список E2E')
    await page.getByLabel(/Происхождение списка/).fill('Проверка интерфейса')
    await page.getByLabel(/Пункты списка/).fill('Исходный пункт')
    await page.getByRole('button', { name: 'Добавить список' }).click()
    await expect(page.getByRole('cell', { name: 'Исходный пункт' })).toBeVisible()

    await page.getByRole('button', { name: 'Добавить пункт' }).click()
    let dialog = page.getByRole('dialog', { name: 'Новый пункт контрольного списка' })
    await dialog.getByLabel(/Текст пункта/).fill('Добавленный пункт')
    await dialog.getByRole('button', { name: 'Создать пункт' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('cell', { name: 'Добавленный пункт' })).toBeVisible()

    await page.getByRole('button', { name: 'Изменить пункт 2' }).click()
    dialog = page.getByRole('dialog', { name: 'Изменить пункт контрольного списка' })
    await dialog.getByLabel(/Номер пункта/).fill('3')
    await dialog.getByLabel(/Текст пункта/).fill('Изменённый пункт')
    await dialog.getByRole('button', { name: 'Сохранить изменения' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('cell', { name: 'Изменённый пункт' })).toBeVisible()
    await expect(page.getByRole('cell', { name: '3', exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Удалить пункт 3' }).click()
    dialog = page.getByRole('dialog', { name: 'Удалить пункт контрольного списка?' })
    await dialog.getByRole('button', { name: 'Удалить' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('cell', { name: 'Изменённый пункт' })).toHaveCount(0)
    await expect(page.getByRole('cell', { name: 'Исходный пункт' })).toBeVisible()
  })
})
