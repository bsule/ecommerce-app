import { expect, test } from 'vitest'
import { healthResponse } from '../routes/api/health'

test('reports the web service as available', async () => {
  const response = healthResponse()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ status: 'ok' })
})
