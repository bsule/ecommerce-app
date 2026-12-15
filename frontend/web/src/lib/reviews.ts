import { queryOptions } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'

const input = z.object({
  slug: z.string().min(1),
  page: z.number().int().positive().default(1),
  sort: z.enum(['newest', 'highest', 'lowest']).default('newest'),
})

const getReviews = createServerFn()
  .validator(input)
  .handler(async ({ data }) => {
    const client = await sessionClient()
    const [reviews, summary] = await Promise.all([
      client.GET('/api/items/{slug}/reviews/', {
        params: {
          path: { slug: data.slug },
          query: { page: data.page, sort: data.sort },
        },
      }),
      client.GET('/api/items/{slug}/reviews/summary/', {
        params: { path: { slug: data.slug } },
      }),
    ])
    if (!reviews.data || !summary.data)
      throw new Error('Reviews are unavailable.')
    return { reviews: reviews.data, summary: summary.data }
  })

export const addReview = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      slug: z.string().min(1),
      rating: z.number().int().min(1).max(5),
      title: z.string().trim().min(1).max(120),
      body: z.string().trim().min(1).max(4000),
    }),
  )
  .handler(async ({ data: { slug, ...body } }) => {
    const client = await sessionClient()
    const result = await client.POST('/api/items/{slug}/reviews/', {
      params: { path: { slug } },
      body,
    })
    return { ok: result.response.ok, status: result.response.status }
  })

export const deleteReview = createServerFn({ method: 'POST' })
  .validator(z.number().int().positive())
  .handler(async ({ data }) => {
    const client = await sessionClient()
    const result = await client.DELETE('/api/reviews/{id}/', {
      params: { path: { id: data } },
    })
    return { ok: result.response.ok, status: result.response.status }
  })

export function reviewsQuery(slug: string, search: ReviewsSearch = {}) {
  return queryOptions({
    queryKey: ['reviews', slug, search],
    queryFn: () =>
      getReviews({
        data: {
          slug,
          page: search.reviewsPage ?? 1,
          sort: search.reviewsSort ?? 'newest',
        },
      }),
  })
}

export const reviewsSearch = z.object({
  reviewsPage: z.number().int().positive().optional().catch(undefined),
  reviewsSort: z
    .enum(['newest', 'highest', 'lowest'])
    .optional()
    .catch(undefined),
})
export type ReviewsSearch = z.infer<typeof reviewsSearch>
