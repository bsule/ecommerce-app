import { queryOptions } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { django } from '@/server/django.server'

const sort = z.enum([
  'featured',
  'relevance',
  'price_asc',
  'price_desc',
  'rating',
  'newest',
  'best_selling',
  'discount',
])

const priceParam = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(z.string().regex(/^\d+(\.\d{1,2})?$/))
  .optional()
  .catch(undefined)

export const catalogSearch = z.object({
  quickView: z.string().optional().catch(undefined),
  ids: z.string().optional().catch(undefined),
  q: z.string().trim().min(1).max(100).optional().catch(undefined),
  sort: sort.optional().catch(undefined),
  page: z.number().int().positive().optional().catch(undefined),
  page_size: z.number().int().min(1).max(48).optional().catch(undefined),
  min_price: priceParam,
  max_price: priceParam,
  category: z.string().optional().catch(undefined),
  brand: z.string().min(1).optional().catch(undefined),
  featured: z.boolean().optional().catch(undefined),
  on_sale: z.boolean().optional().catch(undefined),
  new: z.boolean().optional().catch(undefined),
  in_stock: z.boolean().optional().catch(undefined),
})

export type CatalogSearch = z.infer<typeof catalogSearch>

export function catalogParams(search: CatalogSearch) {
  const params = { ...search }
  delete params.quickView
  return params
}

const getItems = createServerFn()
  .validator(catalogSearch)
  .handler(async ({ data }) => {
    const { data: items, response } = await django().GET('/api/items/', {
      params: { query: data },
    })
    if (!items) throw new Error(`Catalog request failed (${response.status})`)
    return items
  })

const getProduct = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data: slug }) => {
    const { data, response } = await django().GET('/api/items/{slug}/', {
      params: { path: { slug } },
    })
    if (response.status === 404) throw notFound()
    if (!data) throw new Error(`Product request failed (${response.status})`)
    return data
  })

const getRelated = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data: slug }) => {
    const { data, response } = await django().GET(
      '/api/items/{slug}/related/',
      { params: { path: { slug } } },
    )
    if (!data)
      throw new Error(`Related product request failed (${response.status})`)
    return data
  })

export const itemsQuery = (data: CatalogSearch = {}) =>
  queryOptions({
    queryKey: ['items', data],
    queryFn: () => getItems({ data }),
    staleTime: 60_000,
  })

export const productQuery = (slug: string) =>
  queryOptions({
    queryKey: ['product', slug],
    queryFn: () => getProduct({ data: slug }),
    staleTime: 60_000,
  })

export const relatedQuery = (slug: string) =>
  queryOptions({
    queryKey: ['related', slug],
    queryFn: () => getRelated({ data: slug }),
    staleTime: 60_000,
  })

const getCategory = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data }) => {
    const result = await django().GET('/api/categories/{slug}/', {
      params: { path: { slug: data } },
    })
    if (result.response.status === 404) throw notFound()
    if (!result.data) throw new Error('Category unavailable.')
    return result.data
  })

export const categoryQuery = (slug: string) =>
  queryOptions({
    queryKey: ['category', slug],
    queryFn: () => getCategory({ data: slug }),
    staleTime: 60_000,
  })

const getFacets = createServerFn()
  .validator(catalogSearch)
  .handler(async ({ data }) => {
    const result = await django().GET('/api/items/facets/', {
      params: { query: data },
    })
    if (!result.data) throw new Error('Filters are unavailable.')
    return result.data
  })

export const facetsQuery = (params: CatalogSearch) =>
  queryOptions({
    queryKey: ['facets', params],
    queryFn: () => getFacets({ data: params }),
    staleTime: 60_000,
  })

const getCategories = createServerFn().handler(async () => {
  const result = await django().GET('/api/categories/')
  if (!result.data) throw new Error('Categories are unavailable.')
  return result.data
})

export const categoriesQuery = queryOptions({
  queryKey: ['catalog-categories'],
  queryFn: () => getCategories(),
  staleTime: 60_000,
})
