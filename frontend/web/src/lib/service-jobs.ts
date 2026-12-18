import { errorMessage } from '@/lib/api/errors'
import { createServerFn } from '@tanstack/react-start'
import { redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'

export const loadJobs = createServerFn()
  .validator(z.string().trim().max(60).optional())
  .handler(async ({ data: category }) => {
    const api = await sessionClient()
    const [own, matching] = await Promise.all([
      api.GET('/api/service-jobs/'),
      api.GET('/api/service-jobs/matching/'),
    ])
    if (own.response.status === 401)
      throw redirect({
        to: '/services/login',
        search: {
          redirect: category
            ? `/services/jobs?category=${encodeURIComponent(category)}`
            : '/services/jobs',
        },
      })
    if (!own.data || !matching.data)
      throw new Error('Jobs could not be loaded.')
    const jobs = await Promise.all(
      own.data.map(async (job) => {
        const result = await api.GET('/api/service-jobs/{id}/offers/', {
          params: { path: { id: job.id } },
        })
        return { ...job, offers: result.data ?? [] }
      }),
    )
    const matchingJobs = await Promise.all(
      matching.data.map(async (job) => {
        const result = await api.GET('/api/service-jobs/{id}/offers/', {
          params: { path: { id: job.id } },
        })
        return { ...job, offers: result.data ?? [] }
      }),
    )
    return { jobs, matching: matchingJobs }
  })

export const postJob = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      service_address: z.string().trim().max(240),
      zip_code: z.string().regex(/^\d{5}$/),
      category: z.string().trim().min(1).max(60),
      scope: z.string().trim().min(1).max(2000),
    }),
  )
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/service-jobs/', { body: data })
    return result.data
      ? null
      : errorMessage(
          result.error,
          'Couldn’t post this job. Check the details and try again.',
        )
  })

export const acceptOffer = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number().int(),
      offer_id: z.number().int(),
      revision: z.number().int(),
    }),
  )
  .handler(async ({ data: { id, offer_id, revision } }) => {
    const api = await sessionClient()
    const result = await api.POST(
      '/api/service-jobs/{id}/offers/{offer_id}/accept/',
      {
        params: { path: { id, offer_id } },
        body: { revision },
      },
    )
    return result.data
      ? null
      : errorMessage(
          result.error,
          'This offer changed or is no longer available. Review the latest offers.',
        )
  })

export const sendOffer = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number().int(),
      listing: z.number().int().positive(),
      scope: z.string().trim().min(1).max(2000),
      price_cents: z.number().int().min(1).max(10000000),
      start: z.iso.datetime(),
      withdrawn: z.boolean(),
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.PUT('/api/service-jobs/{id}/offers/', {
      params: { path: { id } },
      body,
    })
    return result.data
      ? null
      : errorMessage(
          result.error,
          'Offer could not be saved. Check the listing, price, and time.',
        )
  })

export const closeJob = createServerFn({ method: 'POST' })
  .validator(z.number().int())
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/service-jobs/{id}/close/', {
      params: { path: { id: data } },
    })
    if (!result.data) throw new Error('Job could not be closed.')
  })

export const withdrawOffer = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number().int(),
      offer_id: z.number().int(),
      revision: z.number().int(),
    }),
  )
  .handler(async ({ data: { id, offer_id, revision } }) => {
    const api = await sessionClient()
    const result = await api.POST(
      '/api/service-jobs/{id}/offers/{offer_id}/withdraw/',
      {
        params: { path: { id, offer_id } },
        body: { revision },
      },
    )
    if (!result.data) throw new Error('Offer could not be withdrawn.')
  })
