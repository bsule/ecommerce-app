import { expect, test } from '@playwright/test'

test('navigates from the home page to a product through catalog search', async ({
  page,
}) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Tech for every day.' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Browse products' }).click()
  await page
    .getByRole('searchbox', { name: 'Search products' })
    .fill('iPhone 18')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page).toHaveURL(/q=iPhone/)
  await page.getByRole('link', { name: /iPhone 18 Pro/ }).click()
  await expect(
    page.getByRole('heading', { name: 'iPhone 18 Pro' }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Specifications' }),
  ).toBeVisible()
})

test('serves crawler endpoints and a real product 404', async ({ request }) => {
  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.ok()).toBeTruthy()
  expect(await sitemap.text()).toContain('/products/iphone-18-pro')
  const robots = await request.get('/robots.txt')
  expect(await robots.text()).toContain('/sitemap.xml')
  const missing = await request.get('/products/no-such-product')
  expect(missing.status()).toBe(404)
})

test('quick view masks its address and reload opens the standalone product', async ({
  page,
}) => {
  await page.goto('/search?q=iPhone%2018')
  await page
    .locator('.products > div')
    .filter({
      has: page.getByRole('heading', { name: 'iPhone 18 Pro', exact: true }),
    })
    .getByRole('link', { name: 'Quick view', exact: true })
    .click()
  await expect(
    page.getByRole('dialog', { name: 'iPhone 18 Pro' }),
  ).toBeVisible()
  await expect(page).toHaveURL('/products/iphone-18-pro')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Shop all' })).toBeVisible()
  await expect(page).toHaveURL(/\/search\?q=iPhone/)
  await page
    .locator('.products > div')
    .filter({
      has: page.getByRole('heading', { name: 'iPhone 18 Pro', exact: true }),
    })
    .getByRole('link', { name: 'Quick view', exact: true })
    .click()
  await expect(page).toHaveURL('/products/iphone-18-pro')
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'iPhone 18 Pro', level: 1 }),
  ).toBeVisible()
})

test('preserves a wishlist and server-renders a shareable comparison', async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/search?q=iPhone%2018')
  const save = page.getByRole('button', { name: 'Save iPhone 18 Pro' })
  await save.click()
  await expect(save).toHaveAttribute('aria-pressed', 'true')
  await page
    .locator('.products > div')
    .filter({ has: save })
    .getByRole('checkbox', { name: 'Compare' })
    .check()
  await page.getByRole('link', { name: 'Compare (1)' }).click()
  const comparison = page.url()
  const fresh = await browser.newPage({ javaScriptEnabled: false })
  await fresh.goto(comparison)
  await expect(
    fresh.getByRole('columnheader', { name: /iPhone 18 Pro/ }),
  ).toBeVisible()
  await fresh.close()
  await page.getByRole('link', { name: 'Wishlist' }).click()
  await expect(
    page.getByRole('heading', { name: 'iPhone 18 Pro' }),
  ).toBeVisible()
  const grid = page.locator('main .products')
  const card = grid.locator('.product')
  await expect(card).toHaveCount(1)
  expect((await card.boundingBox())!.width).toBeLessThan(
    (await grid.boundingBox())!.width / 2,
  )
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'iPhone 18 Pro' }),
  ).toBeVisible()
})

test('persists the selected theme in server-rendered HTML', async ({
  page,
}) => {
  await page.goto('/')
  await expect(
    page.getByRole('radio', { name: 'Dark', exact: true }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('radio', { name: 'Dark', exact: true }).press('Space')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const response = await page.request.get('/')
  expect(await response.text()).toContain('data-theme="dark"')
  await page.getByRole('radio', { name: 'Follow system' }).press('Space')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'system')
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
  await query.fill('iPhone 18')
  const result = palette.getByRole('link', { name: 'iPhone 18 Pro' })
  await expect(result).toBeVisible()
  await query.press('ArrowDown')
  await expect(result).toBeFocused()
  await result.press('Enter')
  await expect(page).toHaveURL('/products/iphone-18-pro')
})

test('filters a department and restores its filter on reload', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByText('Departments', { exact: true }).click()
  await page.getByRole('link', { name: 'Phones', exact: true }).click()
  await page
    .getByRole('searchbox', { name: 'Search products' })
    .fill('iPhone 18')
  await page.getByRole('button', { name: 'Apply' }).click()
  await expect(page).toHaveURL(/\/c\/phones\?q=iPhone/)
  await page.reload()
  await expect(
    page.getByRole('searchbox', { name: 'Search products' }),
  ).toHaveValue('iPhone 18')
  await expect(page.getByRole('link', { name: /iPhone 18 Pro/ })).toBeVisible()
})

test('low-motion mobile keyboard navigation restores quick-view focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/search?q=iPhone%2018')
  const opener = page
    .locator('.products > div')
    .filter({
      has: page.getByRole('heading', { name: 'iPhone 18 Pro', exact: true }),
    })
    .getByRole('link', { name: 'Quick view', exact: true })
  await opener.focus()
  await opener.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'iPhone 18 Pro' })
  await expect(dialog).toBeVisible()
  await expect(
    dialog.getByRole('button', { name: 'Close quick view' }),
  ).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('syncs saved products across tabs', async ({ context, page }) => {
  const other = await context.newPage()
  await other.goto('/wishlist')
  await expect(other.getByText('Your wishlist is empty.')).toBeVisible()
  await page.goto('/search?q=iPhone%2018')
  const save = page.getByRole('button', { name: 'Save iPhone 18 Pro' })
  await save.click()
  await expect(
    other.getByRole('heading', { name: 'iPhone 18 Pro' }),
  ).toBeVisible()
  await save.click()
  await expect(other.getByText('Your wishlist is empty.')).toBeVisible()
})

test('renders parseable product and breadcrumb metadata', async ({ page }) => {
  await page.goto('/products/iphone-18-pro')
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
    'href',
    '/products/iphone-18-pro',
  )
  const metadata = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents()
  const payloads = metadata.map((text) => JSON.parse(text))
  expect(payloads).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        '@type': 'Product',
        sku: 'iphone-18-pro',
        offers: expect.objectContaining({ priceCurrency: 'USD' }),
      }),
      expect.objectContaining({
        '@type': 'BreadcrumbList',
        itemListElement: expect.arrayContaining([
          expect.objectContaining({ name: 'iPhone 18 Pro' }),
        ]),
      }),
    ]),
  )
})

test('walks from the mobile catalog to the next page with keyboard controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/search')
  const sort = page.getByRole('combobox', { name: 'Sort products' })
  await sort.focus()
  await sort.selectOption('price_desc')
  await sort.press('Tab')
  const apply = page.getByRole('button', { name: 'Apply' })
  await apply.focus()
  await apply.press('Enter')
  await expect(page).toHaveURL(/sort=price_desc/)
  const pageTwo = page
    .getByRole('navigation', { name: 'Product pages' })
    .getByRole('link', { name: '2' })
  await pageTwo.focus()
  await pageTwo.press('Enter')
  await expect(page).toHaveURL(/page=2/)
  await expect(
    page
      .getByRole('navigation', { name: 'Product pages' })
      .locator('[aria-current="page"]'),
  ).toHaveCount(1)
  await expect(
    page
      .getByRole('navigation', { name: 'Product pages' })
      .getByRole('link', { name: '2' }),
  ).toHaveAttribute('aria-current', 'page')
})

test('remembers submitted searches after reload and clears them on request', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Search products' }).click()
  const dialog = page.getByRole('dialog', { name: 'Search products' })
  const input = dialog.getByRole('searchbox', { name: 'Search catalog' })
  await input.fill('not in the catalogue')
  await input.press('Enter')
  await expect(page.getByText('No products match these filters.')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Search products' }).click()
  await expect(
    dialog.getByRole('link', { name: 'not in the catalogue' }),
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(
    dialog.getByRole('heading', { name: 'Recent searches' }),
  ).toHaveCount(0)
})

test('dismisses search only when clicking outside the dialog', async ({
  page,
}) => {
  await page.goto('/')
  const trigger = page.getByRole('button', { name: 'Search products' })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Search products' })
  await dialog.getByRole('heading', { name: 'Search products' }).click()
  await expect(dialog).toBeVisible()
  await page.mouse.click(4, 4)
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})
