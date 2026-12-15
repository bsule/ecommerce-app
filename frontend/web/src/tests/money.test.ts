import { expect, test } from 'vitest'
import { cents, decimal } from '@/lib/money'

test('recomputes cart amounts in whole cents', () => {
  expect(decimal(cents('89.99') * 2n + cents('0.02'))).toBe('180.00')
  expect(decimal(cents('3.04'))).toBe('3.04')
})
