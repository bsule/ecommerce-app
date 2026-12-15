import { expect, test } from '@playwright/test'

test('navigates from the home page to a product through catalog search', async ({
  page,
}) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Find your next upgrade.' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Explore the catalog' }).click()
  await page.getByRole('searchbox', { name: 'Search products' }).fill('iPhone')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page).toHaveURL(/q=iPhone/)
  await page.getByRole('link', { name: /iPhone 15/ }).click()
  await expect(page.getByRole('heading', { name: 'iPhone 15' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Specifications' }),
  ).toBeVisible()
})

test('serves crawler endpoints and a real product 404', async ({ request }) => {
  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.ok()).toBeTruthy()
  expect(await sitemap.text()).toContain('/products/iphone-15')
  const robots = await request.get('/robots.txt')
  expect(await robots.text()).toContain('/sitemap.xml')
  const missing = await request.get('/products/no-such-product')
  expect(missing.status()).toBe(404)
})

test('quick view masks its address and reload opens the standalone product', async ({
  page,
}) => {
  await page.goto('/search?q=iPhone')
  await page.getByRole('link', { name: 'Quick view', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'iPhone 15' })).toBeVisible()
  await expect(page).toHaveURL('/products/iphone-15')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Shop all' })).toBeVisible()
  await expect(page).toHaveURL(/\/search\?q=iPhone/)
  await page.getByRole('link', { name: 'Quick view', exact: true }).click()
  await expect(page).toHaveURL('/products/iphone-15')
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'iPhone 15', level: 1 }),
  ).toBeVisible()
})

test('preserves a wishlist and server-renders a shareable comparison', async ({
  page,
  browser,
}) => {
  await page.goto('/search?q=iPhone')
  const save = page.getByRole('button', { name: 'Save iPhone 15' })
  await save.click()
  await expect(save).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('checkbox', { name: 'Compare' }).check()
  await page.getByRole('link', { name: 'Compare (1)' }).click()
  const comparison = page.url()
  const fresh = await browser.newPage({ javaScriptEnabled: false })
  await fresh.goto(comparison)
  await expect(
    fresh.getByRole('columnheader', { name: /iPhone 15/ }),
  ).toBeVisible()
  await fresh.close()
  await page.getByRole('link', { name: 'Wishlist' }).click()
  await expect(page.getByRole('heading', { name: 'iPhone 15' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'iPhone 15' })).toBeVisible()
})

test('persists the selected theme in server-rendered HTML', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Color theme' }).selectOption('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const response = await page.request.get('/')
  expect(await response.text()).toContain('data-theme="dark"')
})

test('opens search by shortcut and selects a product using the keyboard', async ({
  page,
}) => {
  await page.goto('/')
  await expect(
    page.getByRole('button', { name: 'Search products' }),
  ).toBeVisible()
  await page.keyboard.press('/')
  const palette = page.getByRole('dialog', { name: 'Search products' })
  const query = palette.getByRole('searchbox', { name: 'Search catalog' })
  await expect(query).toBeFocused()
  await query.fill('iPhone')
  const result = palette.getByRole('link', { name: 'iPhone 15' })
  await expect(result).toBeVisible()
  await query.press('ArrowDown')
  await expect(result).toBeFocused()
  await result.press('Enter')
  await expect(page).toHaveURL('/products/iphone-15')
})
