import { expect, test, type Browser, type Page } from '@playwright/test'
import { finishAppointment } from './backend'

const password = 'Demo-test-Wheel-122!'

async function signUp(page: Page, username: string) {
  await expect(
    page.getByRole('heading', { name: 'Create your account' }),
  ).toBeVisible()
  // The form mounts on the client; refill if a re-render cleared a field.
  await expect(async () => {
    await page.getByLabel('Username', { exact: true }).fill(username)
    await page
      .getByLabel('Email', { exact: true })
      .fill(`${username}@example.test`)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByLabel('Confirm password', { exact: true }).fill(password)
    await expect(page.getByLabel('Username', { exact: true })).toHaveValue(
      username,
      { timeout: 500 },
    )
  }).toPass()
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).not.toHaveURL(/signup/)
}

type Viewport = { width: number; height: number } | null

async function staffSession(
  browser: Browser,
  baseURL: string,
  viewport: Viewport,
) {
  const context = await browser.newContext({
    baseURL,
    ...(viewport && { viewport }),
  })
  const page = await context.newPage()
  await page.goto('/services/login?redirect=%2Fservices%2Fstaff')
  await page.getByLabel('Username', { exact: true }).fill('e2e-staff')
  await page.getByLabel('Password', { exact: true }).fill('E2E-Staff-451!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Marketplace staff' }),
  ).toBeVisible()
  return { context, page }
}

for (const [size, viewport] of [
  ['desktop', null],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`a new provider is approved, publishes, and completes a reviewed booking on ${size}`, async ({
    page,
    browser,
    browserName,
    baseURL,
  }) => {
    test.setTimeout(120_000)
    if (viewport) await page.setViewportSize(viewport)
    const id = crypto.randomUUID().slice(0, 8)
    const business = `Release Wheels ${id}`
    const title = `Release tune-up ${id}`
    const zip = `9${String(Math.floor(Math.random() * 9000) + 1000)}`
    const customer = `release-customer-${id}`

    // A fresh account applies and saves a draft before submitting.
    await page.goto('/services/signup?redirect=%2Fservices%2Fapply')
    await signUp(page, `release-owner-${id}`)
    await expect(page).toHaveURL(/\/services\/apply/)
    await page.getByLabel('Business name').fill(business)
    await page.getByLabel('Neighborhood').fill('Outer Sunset')
    await page.getByLabel('Contact email').fill(`owner-${id}@example.test`)
    await page.getByLabel('Service category').fill('Bike repair')
    await page.getByLabel('How you work').selectOption('drop_off')
    await page.getByLabel('Service ZIP codes').fill(zip)
    await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByText('Application status · draft')).toBeVisible()
    await page.getByRole('button', { name: 'Submit application' }).click()
    await expect(page.getByText('Application status · submitted')).toBeVisible()

    // Staff return it with a reason, the applicant revises, then staff approve.
    const staff = await staffSession(browser, baseURL!, viewport)
    try {
      const application = staff.page
        .locator('article')
        .filter({ hasText: business })
      await application
        .getByLabel(/Reason shown to the applicant/)
        .fill('Add the neighborhood you work from.')
      await application
        .getByRole('button', { name: 'Return for changes' })
        .click()
      await expect(application).toHaveCount(0)

      await page.reload()
      await expect(
        page.getByText('Application status · Changes requested'),
      ).toBeVisible()
      await expect(
        page.getByText('Add the neighborhood you work from.'),
      ).toBeVisible()
      await page.getByLabel('Neighborhood').fill('Outer Sunset workshop')
      await page.getByRole('button', { name: 'Submit application' }).click()
      await expect(
        page.getByText('Application status · submitted'),
      ).toBeVisible()

      await staff.page.reload()
      await expect(application.getByText(/^Revision 2 · from/)).toBeVisible()
      await application.getByRole('button', { name: 'Approve' }).click()
      await expect(application).toHaveCount(0)
    } finally {
      await staff.context.close()
    }

    // The approved owner sets hours and publishes a listing.
    await page.reload()
    await page.getByRole('link', { name: 'Open provider workspace' }).click()
    await page.getByRole('link', { name: business }).click()
    await expect(page.getByRole('heading', { name: business })).toBeVisible()
    const calendar = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Calendar' }) })
    const week = calendar.getByLabel('Next seven calendar days')
    for (const [index, day] of [
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ].entries()) {
      await calendar.getByLabel('Weekly day').selectOption(String(index))
      await calendar.getByRole('button', { name: 'Add hours' }).click()
      await calendar.getByRole('button', { name: 'Save hours' }).click()
      await expect(
        week.getByRole('button', {
          name: new RegExp(`^${day.slice(0, 3)} \\d+\\s*09:00–17:00$`),
        }),
      ).toBeVisible()
    }

    const listings = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Listings' }) })
    await listings.getByText('Create a service draft').click()
    const draft = listings.locator('details').first()
    await draft.getByLabel('Title').fill(title)
    await draft.getByLabel('Category', { exact: true }).fill('Bike repair')
    await draft
      .getByLabel('Description')
      .fill('Gears, brakes and a safety check.')
    await draft
      .getByLabel('Included work (one item per line)')
      .fill('Gear adjustment\nBrake adjustment')
    await draft.getByLabel('Price (USD)').fill('40')
    await draft.getByLabel('Duration (minutes)').fill('60')
    await draft.getByRole('button', { name: 'Save listing' }).click()

    const editor = listings
      .locator('details')
      .filter({ hasText: `${title} · Draft or paused` })
    await editor.locator('summary').click()
    await editor.getByLabel('Published').check()
    await editor.getByRole('button', { name: 'Save listing' }).click()
    await expect(
      editor.getByText(/List what the service does not include/),
    ).toBeVisible()
    await editor
      .getByLabel('Not included (one item per line, required to publish)')
      .fill('Replacement parts')
    await editor.getByRole('button', { name: 'Save listing' }).click()
    await expect(
      listings.locator('summary').filter({ hasText: `${title} · Published` }),
    ).toBeVisible()

    // A signed-out customer picks a time, signs up, and keeps the selection.
    const shopper = await browser.newContext({
      baseURL,
      ...(viewport && { viewport }),
    })
    const customerPage = await shopper.newPage()
    try {
      await customerPage.goto(`/services?zip=${zip}`)
      await customerPage.getByRole('link', { name: new RegExp(title) }).click()
      await expect(customerPage.getByText('Replacement parts')).toBeVisible()
      await customerPage.getByRole('link', { name: 'Choose a time' }).click()
      const date = new Date(
        Date.now() + (browserName === 'webkit' ? 4 : 3) * 86_400_000,
      )
      await customerPage
        .getByLabel('Date', { exact: true })
        .fill(date.toISOString().slice(0, 10))
      await customerPage.getByRole('radio').first().check()
      await customerPage.getByLabel('Notes for the workshop').fill(customer)
      await customerPage
        .getByRole('button', { name: 'Sign in to request' })
        .click()
      await customerPage
        .getByRole('link', { name: 'Create an account' })
        .click()
      await signUp(customerPage, customer)
      await expect(customerPage).toHaveURL(/\/book/)
      await expect(
        customerPage.getByLabel('Notes for the workshop'),
      ).toHaveValue(customer)
      await customerPage
        .getByRole('button', { name: 'Request appointment' })
        .click()
      await expect(
        customerPage.getByRole('heading', { name: 'Request sent' }),
      ).toBeVisible()

      // The provider confirms, the appointment happens, and the provider completes it.
      await page.reload()
      const request = page.locator('article').filter({ hasText: customer })
      await request
        .getByRole('button', { name: 'Confirm', exact: true })
        .click()
      await expect(request.getByText(/confirmed ·/)).toBeVisible()
      finishAppointment(customer, browserName === 'webkit' ? 6 : 3)
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      )
      expect(overflow).toBeLessThanOrEqual(0)
      await page.reload()
      await request.getByRole('button', { name: 'Mark complete' }).click()
      await expect(request.getByText(/completed ·/)).toBeVisible()

      // Only now can the customer leave a verified review.
      await customerPage.goto('/services/appointments')
      const visit = customerPage.locator('article').filter({ hasText: title })
      await expect(visit.getByText(/completed ·/)).toBeVisible()
      await visit.getByText('Review provider').click()
      await visit.getByLabel('Rating').selectOption('5')
      await visit.getByLabel('Comment').fill(`Quick and careful ${id}`)
      await visit.getByRole('button', { name: 'Save review' }).click()
      await expect(visit.getByText('Edit your review')).toBeVisible()

      await customerPage.goto(`/services?zip=${zip}`)
      await customerPage.getByRole('link', { name: new RegExp(title) }).click()
      await expect(
        customerPage.getByText(`Quick and careful ${id}`),
      ).toBeVisible()
      await expect(
        customerPage.getByText(/Verified appointment/).first(),
      ).toBeVisible()
    } finally {
      await shopper.close()
    }
  })
}
