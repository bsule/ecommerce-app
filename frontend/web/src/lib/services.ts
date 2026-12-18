import { queryOptions } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { django } from '@/server/django.server'

export const discoverySearch = z.object({
  zip: z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().regex(/^\d{5}$/))
    .optional()
    .catch(undefined),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  category: z.string().trim().max(60).optional().catch(undefined),
  max_price: z.coerce.number().int().min(0).optional().catch(undefined),
  mode: z.enum(['drop_off', 'in_home']).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
})
export type DiscoverySearch = z.infer<typeof discoverySearch>

const list = createServerFn()
  .validator(discoverySearch)
  .handler(async ({ data }) => {
    const result = await django().GET('/api/services/', {
      params: { query: data },
    })
    if (!result.data) throw new Error('Services could not be loaded.')
    return result.data
  })

const detail = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data }) => {
    const result = await django().GET('/api/services/{slug}/', {
      params: { path: { slug: data } },
    })
    if (result.response.status === 404) throw notFound()
    if (!result.data) throw new Error('Service could not be loaded.')
    return result.data
  })

export const servicesQuery = (search: DiscoverySearch) =>
  queryOptions({
    queryKey: ['services', search],
    queryFn: () => list({ data: search }),
    staleTime: 30_000,
  })

export const serviceQuery = (slug: string) =>
  queryOptions({
    queryKey: ['service', slug],
    queryFn: () => detail({ data: slug }),
    staleTime: 30_000,
  })

const wholeDollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
const withCents = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
})
/** $45 for whole dollars, $4.80 (never $4.8) otherwise. */
export const servicePrice = {
  format: (dollars: number) =>
    (Number.isInteger(dollars) ? wholeDollars : withCents).format(dollars),
}
