import { expect, test } from '@playwright/test'

test('customer requests a service and the provider confirms it', async ({
  page,
  browser,
  browserName,
}) => {
  const username = `service-${crypto.randomUUID().slice(0, 8)}`
  await page.goto('/signup')
  await page.getByLabel('Username', { exact: true }).fill(username)
  await page
    .getByLabel('Email', { exact: true })
    .fill(`${username}@example.test`)
  await page
    .getByLabel('Password', { exact: true })
    .fill('Demo-test-Wheel-122!')
  await page
    .getByLabel('Confirm password', { exact: true })
    .fill('Demo-test-Wheel-122!')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).not.toHaveURL(/signup/)

  await page.goto('/services?zip=94110')
  await expect(
    page.getByRole('heading', { name: 'Services near 94110' }),
  ).toBeVisible()
  await page.getByRole('link', { name: /Bike wash & drivetrain clean/ }).click()
  await page.getByRole('link', { name: 'Choose a time' }).click()
  const date = new Date(
    Date.now() + (browserName === 'webkit' ? 4 : 3) * 86_400_000,
  )
  await page
    .getByLabel('Date', { exact: true })
    .fill(date.toISOString().slice(0, 10))
  await page.getByRole('radio').first().check()
  await page.getByLabel('Notes for the workshop').fill(username)
  await page.getByRole('button', { name: 'Request appointment' }).click()
  await expect(
    page.getByRole('heading', { name: 'Request sent' }),
  ).toBeVisible()

  const provider = await browser.newContext()
  try {
    const workspace = await provider.newPage()
    await workspace.goto(new URL('/login', page.url()).href)
    await workspace.getByLabel('Username', { exact: true }).fill('e2e-staff')
    await workspace
      .getByLabel('Password', { exact: true })
      .fill('E2E-Staff-451!')
    await workspace
      .getByRole('button', { name: 'Sign in', exact: true })
      .click()
    await expect(workspace).not.toHaveURL(/login/)
    await workspace.goto(
      new URL('/services/workspace/spoke-house', page.url()).href,
    )
    const appointment = workspace
      .locator('article')
      .filter({ hasText: username })
    await appointment
      .getByRole('button', { name: 'Confirm', exact: true })
      .click()
    await expect(appointment.getByText(/confirmed ·/)).toBeVisible()
  } finally {
    await provider.close()
  }

  await page.getByRole('link', { name: 'View my appointments' }).click()
  await expect(
    page
      .locator('article')
      .filter({ hasText: username })
      .getByText(/confirmed ·/),
  ).toBeVisible()
})
