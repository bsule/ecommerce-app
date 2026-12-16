import { expect, test } from '@playwright/test'

test('keeps a guest cart across reload, then merges it and checks out', async ({
  page,
}) => {
  const username = `checkout-${crypto.randomUUID().slice(0, 8)}`
  await page.goto('/products/iphone-18-pro')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await expect(page.getByRole('dialog', { name: 'Your cart' })).toBeVisible()
  await page
    .getByRole('dialog', { name: 'Your cart' })
    .getByRole('link', { name: 'View cart', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'iPhone 18 Pro' }),
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'iPhone 18 Pro' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Checkout', exact: true }).click()
  await expect(page).toHaveURL(/login.*checkout/)
  await page.getByRole('link', { name: 'Create an account' }).click()
  await page.getByLabel('Email').fill(`${username}@example.com`)
  await page.getByLabel('Password', { exact: true }).fill('Lantern-Copper-810!')
  await page.getByLabel('Confirm password').fill('Lantern-Copper-810!')
  await page.getByLabel('Username', { exact: true }).fill(username)
  await expect(page.getByLabel('Username', { exact: true })).toHaveValue(
    username,
  )
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(
    page.getByRole('heading', { name: 'Checkout', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Continue to shipping' }).click()
  await page.getByLabel('Full name').fill('Demo User')
  await page.getByLabel('Street address').fill('1 Main St')
  await page.getByLabel('City').fill('Austin')
  await page.getByLabel('State or region').fill('TX')
  await page.getByLabel('Postal code').fill('78701')
  await page.getByRole('button', { name: 'Continue to payment' }).click()
  await page.getByLabel('Name on card').fill('Demo User')
  await page.getByLabel('Card number').fill('4000 0000 0000 0002')
  await page.getByLabel('Expiration month').fill('12')
  await page
    .getByLabel('Expiration year')
    .fill(String(new Date().getFullYear() + 2))
  await page.getByLabel('Security code').fill('123')
  await page.getByRole('button', { name: 'Place order' }).click()
  await expect(page.getByRole('alert')).toHaveText('Your card was declined.')
  await page.getByLabel('Card number').fill('4242 4242 4242 4242')
  await page.getByRole('button', { name: 'Place order' }).click()
  await expect(page.getByRole('heading', { name: /^Order EC-/ })).toBeVisible()
  const cookies = await page.context().cookies()
  expect(cookies.find((cookie) => cookie.name === 'ec_access')?.httpOnly).toBe(
    true,
  )
  expect(cookies.find((cookie) => cookie.name === 'ec_refresh')?.httpOnly).toBe(
    true,
  )
  await expect(page.evaluate(() => document.cookie)).resolves.not.toContain(
    'ec_access',
  )
  await page.getByRole('button', { name: 'Open cart' }).click()
  const drawer = page.getByRole('dialog', { name: 'Your cart' })
  await drawer.getByRole('link', { name: 'View cart', exact: true }).click()
  await expect(
    page.getByRole('main').getByText('Your cart is empty.'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('link', { name: 'Your account', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Your account' }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: /^EC-/ })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(
    page.getByRole('heading', { name: 'Tech for every day.' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('link', { name: 'Your account', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill('incorrect')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText(
    'Invalid username or password.',
  )
  await page.getByLabel('Password', { exact: true }).fill('Lantern-Copper-810!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Your account' }),
  ).toBeVisible()
  await page.goto('/products/iphone-18-pro')
  await page
    .getByLabel('Title', { exact: true })
    .fill(`Great phone by ${username}`)
  await page
    .getByLabel('Review', { exact: true })
    .fill('Fast and easy to set up.')
  await page.getByRole('button', { name: 'Post review' }).click()
  const review = page
    .getByRole('article')
    .filter({ hasText: `Great phone by ${username}` })
  await expect(review.getByText('Verified purchase')).toBeVisible()
  await review.getByRole('button', { name: 'Delete review' }).click()
  await expect(review).toHaveCount(0)
})

test('coalesces rapid quantity changes and persists them across reload', async ({
  page,
}) => {
  await page.goto('/products/iphone-18-pro')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page
    .getByRole('dialog', { name: 'Your cart' })
    .getByRole('link', { name: 'View cart' })
    .click()
  const increase = page.getByRole('button', {
    name: 'Increase quantity for iPhone 18 Pro',
  })
  await expect(increase).toBeEnabled()
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/_serverFn/'))
      writes.push(request.url())
  })
  await increase.click()
  await increase.click()
  await expect(
    page.getByRole('link', { name: 'Checkout', exact: true }),
  ).toBeVisible()
  expect(writes).toHaveLength(1)
  await page.reload()
  await expect(
    page
      .getByLabel('Quantity for iPhone 18 Pro')
      .getByText('3', { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Remove' }).click()
  await expect(
    page.getByRole('main').getByText('Your cart is empty.'),
  ).toBeVisible()
  await expect.poll(() => writes.length).toBe(2)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(
    page
      .getByLabel('Quantity for iPhone 18 Pro')
      .getByText('3', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toHaveCount(0)
  await page.reload()
  await expect(
    page
      .getByLabel('Quantity for iPhone 18 Pro')
      .getByText('3', { exact: true }),
  ).toBeVisible()
})

test('rejects cross-site calls to the sign-in server function', async ({
  page,
}) => {
  await page.goto('/login')
  await page.getByLabel('Username', { exact: true }).fill('not-a-real-account')
  await page.getByLabel('Password', { exact: true }).fill('not-a-real-password')
  const original = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && request.url().includes('/_serverFn/'),
  )
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const request = await original
  const body = request.postDataBuffer()
  expect(body).not.toBeNull()
  await expect(page.getByRole('alert')).toHaveText(
    'Invalid username or password.',
  )
  const response = await page.request.post(request.url(), {
    headers: {
      'content-type': request.headers()['content-type'] ?? 'application/json',
      origin: 'https://outside.invalid',
      'sec-fetch-site': 'cross-site',
      'x-tsr-server-fn': 'true',
    },
    data: body ?? undefined,
  })
  expect(response.status()).toBe(403)
})
