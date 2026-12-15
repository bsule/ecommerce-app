import createClient from 'openapi-fetch'
import type { paths } from '@/lib/api/schema.gen'

export function django() {
  return createClient<paths>({
    baseUrl: process.env.DJANGO_API_URL ?? 'http://127.0.0.1:8000',
  })
}
