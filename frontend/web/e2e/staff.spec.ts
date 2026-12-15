import { expect, test } from '@playwright/test'

test('staff can open the dashboard and edit inventory', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Username', { exact: true }).fill('e2e-staff')
  await page.getByLabel('Password', { exact: true }).fill('E2E-Staff-451!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('link', { name: 'Store dashboard' }).click()
  await expect(
    page.getByRole('heading', { name: 'Store dashboard' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Products', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Products' })).toBeVisible()
  await page
    .getByRole('searchbox', { name: 'Filter this page' })
    .fill('Nintendo')
  const product = page.getByRole('row').filter({ hasText: 'Nintendo Switch' })
  await product.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Stock', { exact: true }).fill('53')
  await page.getByRole('button', { name: 'Save product' }).click()
  await expect(
    product.getByRole('cell', { name: '53', exact: true }),
  ).toBeVisible()
  const select = product.getByRole('checkbox', {
    name: /Select Nintendo Switch/,
  })
  await select.check()
  await page
    .getByRole('button', { name: 'Deactivate selected', exact: true })
    .click()
  await expect(
    product.getByRole('cell', { name: 'Hidden', exact: true }),
  ).toBeVisible()
  await select.check()
  await page
    .getByRole('button', { name: 'Activate selected', exact: true })
    .click()
  await expect(
    product.getByRole('cell', { name: 'Active', exact: true }),
  ).toBeVisible()
})
