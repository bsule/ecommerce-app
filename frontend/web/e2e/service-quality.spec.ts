import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const bookingDay = new Date(Date.now() + 5 * 86_400_000)
  .toISOString()
  .slice(0, 10)

async function signIn(page: Page, username: string, password: string) {
  await page.goto('/services/login')
  await page.getByLabel('Username', { exact: true }).fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/login/)
}

const publicPages = [
  '/services',
  '/services?zip=94110',
  '/services?zip=00000',
  '/services/spoke-house-cleaning',
  `/services/spoke-house-cleaning/book?date=${bookingDay}`,
  '/services/login',
  '/services/signup',
  '/services/jobs',
  '/services/forgot-password',
  '/services/reset-password?uid=x&token=y',
]
const staffPages = [
  '/services/appointments',
  '/services/jobs',
  '/services/workspace/spoke-house',
  '/services/staff',
  '/services/staff?queue=payments&show=all',
]

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze()
  return results.violations
    .filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    )
    .map((violation) => `${violation.id}: ${violation.nodes[0]?.target}`)
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`marketplace pages have no serious axe violations in ${colorScheme} mode`, async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await page.emulateMedia({ colorScheme })
    for (const path of publicPages) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await seriousViolations(page), path).toEqual([])
    }
    await signIn(page, 'e2e-staff', 'E2E-Staff-451!')
    for (const path of staffPages) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await seriousViolations(page), path).toEqual([])
    }
  })
}

test('marketplace pages fit a narrow phone screen', async ({ browser }) => {
  test.setTimeout(90_000)
  const context = await browser.newContext({
    viewport: { width: 375, height: 740 },
    hasTouch: true,
  })
  const page = await context.newPage()
  try {
    const overflow = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      )
    for (const path of publicPages) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await overflow(), path).toBeLessThanOrEqual(0)
    }
    await signIn(page, 'e2e-staff', 'E2E-Staff-451!')
    for (const path of staffPages) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await overflow(), path).toBeLessThanOrEqual(0)
    }
  } finally {
    await context.close()
  }
})

test('a customer can choose a time with the keyboard and see focus', async ({
  page,
  browserName,
}) => {
  await page.goto(`/services/spoke-house-cleaning/book?date=${bookingDay}`)
  const first = page.getByRole('radio').first()
  await expect(first).toBeVisible()
  // WebKit only moves Tab focus to links with the Option key held.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  for (let step = 0; step < 40; step++) {
    await page.keyboard.press(tab)
    if (await first.evaluate((node) => node === document.activeElement)) break
  }
  await expect(first).toBeFocused()
  const focusStyle = await first.evaluate((node) => {
    const style = getComputedStyle(node)
    const label = node.closest('label')
    const labelStyle = label ? getComputedStyle(label) : null
    return [
      style.outlineStyle,
      style.boxShadow,
      labelStyle?.outlineStyle,
      labelStyle?.boxShadow,
    ].join(' ')
  })
  expect(focusStyle).not.toBe('none none none none')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio').nth(1)).toBeChecked()
  await page.getByLabel('Notes for the workshop').focus()
  await page.keyboard.type('Keyboard only')
  await expect(
    page.getByRole('button', { name: 'Sign in to request' }),
  ).toBeEnabled()
})

test('reduced motion turns off marketplace animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/services?zip=94110')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const moving = await page.evaluate(
    () =>
      [...document.querySelectorAll('*')]
        .map((node) => getComputedStyle(node))
        .filter(
          (style) =>
            style.animationName !== 'none' &&
            parseFloat(style.animationDuration) > 0.01,
        ).length,
  )
  expect(moving).toBe(0)
})

test('both homepage modes keep bookings reachable', async ({ page }) => {
  // Retail mode (the default build) keeps the electronics homepage.
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Tech for every day.' }),
  ).toBeVisible()
  await page.goto('/services')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

  // Services mode sends the homepage to the marketplace; retail stays a link away.
  const services = 'http://localhost:3002'
  await page.goto(`${services}/`)
  await expect(page).toHaveURL(`${services}/services`)
  await page.goto(`${services}/?shop=true`)
  await expect(
    page.getByRole('heading', { name: 'Tech for every day.' }),
  ).toBeVisible()

  // Rolling back is a restart without the flag; appointments live in Django.
  await signIn(page, 'demo-customer', 'Localstead-demo-2026!')
  await page.goto('/services/appointments')
  await expect(
    page.getByRole('heading', { name: 'My appointments' }),
  ).toBeVisible()
  await page.goto(`${services}/services/login`)
  await page.getByLabel('Username', { exact: true }).fill('demo-customer')
  await page
    .getByLabel('Password', { exact: true })
    .fill('Localstead-demo-2026!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.goto(`${services}/services/appointments`)
  await expect(
    page.getByRole('heading', { name: 'My appointments' }),
  ).toBeVisible()
})
