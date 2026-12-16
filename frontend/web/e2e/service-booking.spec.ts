import { expect, test } from '@playwright/test'
import { finishAppointment, manage } from './backend'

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

test('customer accepts a private in-home quote and pays in the local sandbox', async ({
  page,
  browser,
  browserName,
}) => {
  const username = `quote-${crypto.randomUUID().slice(0, 8)}`
  const scope = `Home bike wash for ${username}`
  const address = `123 Test Workshop Lane ${username}`
  await page.goto('/services/signup?redirect=%2Fservices%2Fjobs')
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
  await expect(page).toHaveURL(/\/services\/jobs/)
  await page.getByLabel('Service category').fill('Bike cleaning')
  await page.getByLabel('ZIP code', { exact: true }).fill('94110')
  await page.getByLabel('In-home service address (optional)').fill(address)
  await page.getByLabel('What do you need done?').fill(scope)
  await page.getByRole('button', { name: 'Post job' }).click()
  await expect(page.getByText(scope)).toBeVisible()

  const provider = await browser.newContext({
    timezoneId: 'America/Los_Angeles',
  })
  try {
    const dashboard = await provider.newPage()
    await dashboard.goto(
      new URL('/services/login?redirect=%2Fservices%2Fjobs', page.url()).href,
    )
    await dashboard.getByLabel('Username', { exact: true }).fill('e2e-staff')
    await dashboard
      .getByLabel('Password', { exact: true })
      .fill('E2E-Staff-451!')
    await dashboard
      .getByRole('button', { name: 'Sign in', exact: true })
      .click()
    const job = dashboard.locator('article').filter({ hasText: scope })
    await expect(job).toBeVisible()
    await expect(dashboard.getByText(address)).toHaveCount(0)
    await job.getByLabel('What’s included').fill(scope)
    await job.getByLabel('Price (USD)').fill('60')
    const date = new Date(
      Date.now() + (browserName === 'webkit' ? 9 : 8) * 86_400_000,
    )
    await job
      .getByLabel('Start in your device time zone')
      .fill(`${date.toISOString().slice(0, 10)}T11:00`)
    await job.getByRole('button', { name: 'Send offer' }).click()
    await expect(
      dashboard.getByText('Offer saved.', { exact: true }),
    ).toBeVisible()
    await page.reload()
    await page.getByRole('button', { name: 'Accept offer' }).click()
    await page.getByRole('link', { name: 'View confirmed appointment' }).click()
    await expect(page.getByText(address, { exact: false })).toBeVisible()
    await page.getByText('Sandbox payment · $60', { exact: true }).click()
    await page.getByRole('button', { name: 'Pay in sandbox' }).click()
    await expect(page.getByText(/Paid \$60 · Refunded \$0/)).toBeVisible()

    await dashboard.goto(
      new URL(
        `/services/staff?queue=bookings&show=all&q=${username}`,
        page.url(),
      ).href,
    )
    const heading = await dashboard
      .locator('article .market-provider')
      .first()
      .textContent()
    const bookingId = heading?.match(/#(\d+)/)?.[1]
    expect(bookingId).toBeTruthy()
    await dashboard.goto(
      new URL('/services/staff?queue=payments&show=all', page.url()).href,
    )
    const appointment = dashboard
      .locator('article')
      .filter({ hasText: `Appointment #${bookingId} ·` })
    await appointment.getByLabel('Refund amount (USD)').fill('12')
    await appointment
      .getByLabel('Reason (required)')
      .fill('Partial refund: one item skipped')
    await appointment
      .getByRole('button', { name: 'Refund', exact: true })
      .click()
    await expect(appointment.getByText(/Refunded \$12/)).toBeVisible()
    await expect(
      appointment.getByText(/Partial refund: one item skipped/),
    ).toBeAttached()
    await page.reload()
    await page.getByText('Sandbox payment · $60', { exact: true }).click()
    await expect(page.getByText(/Paid \$60 · Refunded \$12/)).toBeVisible()

    // The visit happens, the provider completes it and the customer reviews it.
    finishAppointment(username, browserName === 'webkit' ? 7 : 4)
    await dashboard.goto(
      new URL('/services/workspace/spoke-house', page.url()).href,
    )
    const visit = dashboard.locator('article').filter({ hasText: scope })
    await visit.getByRole('button', { name: 'Mark complete' }).click()
    await expect(visit.getByText(/completed ·/)).toBeVisible()
    await page.reload()
    await page.getByText('Review provider').click()
    await page.getByLabel('Rating').selectOption('4')
    await page.getByRole('button', { name: 'Save review' }).click()
    await expect(page.getByText('Edit your review')).toBeVisible()

    // Staff pay out the remainder and the journal reconciles.
    await dashboard.goto(
      new URL('/services/staff?queue=payments&show=all', page.url()).href,
    )
    await appointment
      .getByRole('button', { name: 'Record sandbox payout' })
      .click()
    await expect(
      appointment.getByText(/Paid out \$43.20 \(paid\)/),
    ).toBeVisible()
    await expect(appointment.getByText(/Fee \$4\.80/)).toBeVisible()
    await expect(
      appointment.getByText('Journal reconciled', { exact: false }),
    ).toBeVisible()
    expect(manage('reconcile_service_payments')).toMatch(/Reconciled \d+/)
  } finally {
    await provider.close()
  }
})
