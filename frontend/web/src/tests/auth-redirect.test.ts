import { expect, test } from 'vitest'
import { authSearch } from '@/lib/auth-redirect'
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
