import { expect, test } from '@playwright/test'

test('keeps a guest cart across reload, then merges it and checks out', async ({
  page,
}) => {
  const username = `checkout-${crypto.randomUUID().slice(0, 8)}`
  await page.goto('/products/iphone-15')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await expect(page.getByRole('dialog', { name: 'Your cart' })).toBeVisible()
  await page
    .getByRole('dialog', { name: 'Your cart' })
    .getByRole('link', { name: 'View cart', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'iPhone 15' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'iPhone 15' })).toBeVisible()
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
  await page.getByLabel('Full name').fill('Demo User')
  await page.getByLabel('Street address').fill('1 Main St')
  await page.getByLabel('City').fill('Austin')
  await page.getByLabel('State or region').fill('TX')
  await page.getByLabel('Postal code').fill('78701')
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
  await page.getByRole('link', { name: 'Your account', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Your account' }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: /^EC-/ })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(
    page.getByRole('heading', { name: 'Find your next upgrade.' }),
  ).toBeVisible()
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
  await page.goto('/products/iphone-15')
  await page.getByLabel('Title', { exact: true }).fill('Great phone')
  await page
    .getByLabel('Review', { exact: true })
    .fill('Fast and easy to set up.')
  await page.getByRole('button', { name: 'Post review' }).click()
  const review = page.getByRole('article').filter({ hasText: 'Great phone' })
  await expect(review.getByText('Verified purchase')).toBeVisible()
  await review.getByRole('button', { name: 'Delete review' }).click()
  await expect(review).toHaveCount(0)
})
