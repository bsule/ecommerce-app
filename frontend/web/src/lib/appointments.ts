import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { django } from '@/server/django.server'
import { forgetSession, sessionClient } from '@/server/session.server'

const slug = z.string().min(1)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const availability = createServerFn()
  .validator(z.object({ slug, first: day, last: day }))
  .handler(async ({ data }) => {
    const { data: slots } = await django().GET(
      '/api/services/{slug}/availability/',
      {
        params: {
          path: { slug: data.slug },
          query: { first: data.first, last: data.last },
        },
      },
    )
    if (!slots) throw new Error('Availability could not be loaded.')
    return slots
  })

export const customerBookings = createServerFn().handler(async () => {
  const api = await sessionClient()
  const result = await api.GET('/api/bookings/')
  if (result.response.status === 401) {
    forgetSession()
    return null
  }
  if (!result.data) throw new Error('Appointments could not be loaded.')
  return { bookings: result.data, now: Date.now() }
})

export const requestBooking = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      slug,
      start: z.string(),
      notes: z.string().max(1000),
      request_key: z.uuid(),
    }),
  )
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/bookings/', { body: data })
    return result.data
      ? { ok: true as const }
      : {
          ok: false as const,
          message:
            result.response.status === 409
              ? 'That time is no longer available.'
              : 'The request could not be sent. Check your sign-in and try again.',
        }
  })

export const providerList = createServerFn().handler(async () => {
  const api = await sessionClient()
  const result = await api.GET('/api/provider/')
  if (!result.data) throw new Error('Provider workspaces could not be loaded.')
  return result.data
})

export const providerWorkspace = createServerFn()
  .validator(slug)
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const params = { path: { slug: data } }
    const [calendar, bookings, listings] = await Promise.all([
      api.GET('/api/provider/{slug}/calendar/', { params }),
      api.GET('/api/provider/{slug}/bookings/', { params }),
      api.GET('/api/provider/{slug}/listings/', { params }),
    ])
    if (!calendar.data || !bookings.data || !listings.data)
      throw new Error('This workspace could not be loaded.')
    return {
      calendar: calendar.data,
      bookings: bookings.data,
      listings: listings.data,
      today: dayKey(0, calendar.data.timezone),
      now: Date.now(),
    }
  })

export const saveProviderDay = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      slug,
      key: z.string(),
      version: z.number(),
      windows: z.array(z.array(z.number())),
      inherit: z.boolean(),
    }),
  )
  .handler(async ({ data: { slug, ...body } }) => {
    const api = await sessionClient()
    const result = await api.PUT('/api/provider/{slug}/calendar/', {
      params: { path: { slug } },
      body,
    })
    return result.data
      ? null
      : result.response.status === 409
        ? 'The calendar was updated elsewhere. Check the latest hours before saving.'
        : 'Check your hours and try again. Windows cannot overlap.'
  })

export const bookingAction = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number(),
      version: z.number(),
      start: z.string().optional(),
      reason: z
        .enum(['schedule', 'no_longer_needed', 'provider_unavailable', 'other'])
        .optional(),
      action: z.enum([
        'confirm',
        'decline',
        'cancel',
        'propose',
        'accept',
        'reject',
        'complete',
      ]),
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/bookings/{id}/action/', {
      params: { path: { id } },
      body,
    })
    return result.data
      ? null
      : 'That action is no longer available. Check the latest appointment details.'
  })

export function dayKey(offset = 0, timeZone = 'UTC') {
  const local = new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).format(new Date())
  const date = new Date(`${local}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function appointmentTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value))
}

export const saveListing = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      provider: slug,
      listing: slug.optional(),
      category: z.string().trim().min(1).max(60),
      title: z.string().trim().min(1).max(120),
      description: z.string().trim().min(1),
      scope: z.string().trim().min(1),
      price_cents: z.number().int().nonnegative(),
      duration_minutes: z.number().int().min(15).max(720),
      published: z.boolean(),
      offers_in_home: z.boolean(),
      buffer_before: z.number().int().min(0).max(180),
      buffer_after: z.number().int().min(0).max(180),
    }),
  )
  .handler(async ({ data: { provider, listing, ...body } }) => {
    const api = await sessionClient()
    const result = listing
      ? await api.PATCH('/api/provider/{slug}/listings/{listing_slug}/', {
          params: { path: { slug: provider, listing_slug: listing } },
          body,
        })
      : await api.POST('/api/provider/{slug}/listings/', {
          params: { path: { slug: provider } },
          body,
        })
    return result.data
      ? null
      : 'The listing could not be saved. Set weekly hours before publishing.'
  })
