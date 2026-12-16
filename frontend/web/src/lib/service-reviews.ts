import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { django } from '@/server/django.server'
import { sessionClient } from '@/server/session.server'

export const publicServiceReviews = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data }) => {
    const result = await django().GET('/api/services/{slug}/reviews/', {
      params: { path: { slug: data } },
    })
    return result.data
  })

export const saveServiceReview = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number().int(),
      rating: z.number().int().min(1).max(5),
      comment: z.string().max(1500),
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.PUT('/api/bookings/{id}/review/', {
      params: { path: { id } },
      body,
    })
    if (!result.data) throw new Error('Could not save the review.')
  })

export const removeServiceReview = createServerFn({ method: 'POST' })
  .validator(z.number().int())
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.DELETE('/api/bookings/{id}/review/', {
      params: { path: { id: data } },
    })
    if (!result.response.ok) throw new Error('Could not remove the review.')
  })

export const reportServiceReview = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number().int(),
      reason: z.string().trim().min(1).max(400),
    }),
  )
  .handler(async ({ data: { id, reason } }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/service-reviews/{id}/report/', {
      params: { path: { id } },
      body: { reason },
    })
    if (!result.response.ok) throw new Error('Could not report the review.')
  })
