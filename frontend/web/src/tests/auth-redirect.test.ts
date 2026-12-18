import { expect, test } from 'vitest'
import { authSearch, marketplaceAuthSearch } from '@/lib/auth-redirect'
import { errorMessage } from '@/lib/api/errors'

test('accepts only known local post-sign-in destinations', () => {
  expect(authSearch.parse({ redirect: '/checkout' }).redirect).toBe('/checkout')
  expect(authSearch.parse({ redirect: '/order/EC-AB123' }).redirect).toBe(
    '/order/EC-AB123',
  )
  for (const redirect of [
    'https://example.com',
    '//example.com',
    '/\\example.com',
    '/order/../checkout',
    '/order/%2F%2Fexample.com',
    '/admin?outside=1',
  ]) {
    expect(authSearch.parse({ redirect }).redirect).toBeUndefined()
  }
})

test('keeps a chosen appointment time through marketplace sign-in', () => {
  const kept =
    '/services/spoke-house-cleaning/book?date=2027-01-04&start=2027-01-04T17%3A00%3A00Z'
  expect(marketplaceAuthSearch.parse({ redirect: kept }).redirect).toBe(kept)
  expect(
    marketplaceAuthSearch.parse({
      redirect: '/services/jobs?category=Bike%20cleaning',
    }).redirect,
  ).toBe('/services/jobs?category=Bike%20cleaning')
  for (const redirect of [
    '/services/x/book?date=2027-01-04&start=//evil.example',
    '/services/x/book?next=https://evil.example',
    '/services/x/book#start',
    '/services/jobs?category=//evil.example',
  ]) {
    expect(marketplaceAuthSearch.parse({ redirect }).redirect).toBeUndefined()
  }
})

test('surfaces API field errors and uses a fallback for invalid bodies', () => {
  expect(
    errorMessage(
      {
        code: 'validation_error',
        message: 'Check values.',
        fields: { username: ['Already in use.'] },
      },
      'Unable to register.',
    ),
  ).toBe('Already in use.')
  expect(errorMessage(null, 'Unable to register.')).toBe('Unable to register.')
})
