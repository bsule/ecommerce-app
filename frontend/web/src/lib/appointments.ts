import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { django } from '@/server/django.server'
import { forgetSession, sessionClient } from '@/server/session.server'
import { errorMessage } from '@/lib/api/errors'

function errorCode(body: unknown) {
  return body && typeof body === 'object' && 'code' in body
    ? String(body.code)
    : undefined
}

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
    if (result.data) return { ok: true as const, id: result.data.id }
    return {
      ok: false as const,
      code:
        result.response.status === 401
          ? 'not_authenticated'
          : errorCode(result.error),
      message:
        result.response.status === 409
          ? 'That time is no longer available. Choose another time — your notes are kept.'
          : errorMessage(
              result.error,
              'The request could not be sent. Check your sign-in and try again.',
            ),
    }
  })

export const alternativeStarts = createServerFn()
  .validator(z.object({ id: z.number(), first: day, last: day }))
  .handler(async ({ data: { id, ...query } }) => {
    const api = await sessionClient()
    const result = await api.GET('/api/bookings/{id}/alternatives/', {
      params: { path: { id }, query },
    })
    if (!result.data) throw new Error('Open times could not be loaded.')
    return result.data
  })

/** The signed-in person's provider application, or null if they never applied. */
export const providerApplication = createServerFn().handler(async () => {
  const api = await sessionClient()
  const result = await api.GET('/api/provider/application/')
  if (result.response.status === 404) return null
  if (result.response.status === 401)
    throw redirect({
      to: '/services/login',
      search: { redirect: '/services/apply' },
    })
  if (!result.data) throw new Error('Application could not be loaded.')
  return result.data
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
    const [calendar, bookings, listings, providers] = await Promise.all([
      api.GET('/api/provider/{slug}/calendar/', { params }),
      api.GET('/api/provider/{slug}/bookings/', { params }),
      api.GET('/api/provider/{slug}/listings/', { params }),
      api.GET('/api/provider/'),
    ])
    if (!calendar.data || !bookings.data || !listings.data)
      throw new Error('This workspace could not be loaded.')
    const membership = providers.data?.find((item) => item.slug === data)
    return {
      calendar: calendar.data,
      bookings: bookings.data,
      listings: listings.data,
      role: membership?.role ?? 'scheduler',
      name: membership?.name ?? data,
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
      keep_affected: z.boolean().default(false),
    }),
  )
  .handler(async ({ data: { slug, ...body } }) => {
    const api = await sessionClient()
    const result = await api.PUT('/api/provider/{slug}/calendar/', {
      params: { path: { slug } },
      body,
    })
    if (result.data) return null
    const code = errorCode(result.error)
    if (code === 'affects_appointments') {
      const details = (result.error as { details?: { bookings?: number[] } })
        .details
      return {
        message: errorMessage(result.error, 'Appointments are affected.'),
        affected: details?.bookings ?? [],
      }
    }
    return {
      message:
        result.response.status === 409
          ? 'The calendar was updated elsewhere. Check the latest hours before saving.'
          : 'Check your hours and try again. Windows cannot overlap.',
      affected: [] as number[],
    }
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
      key: z.uuid().optional(),
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/bookings/{id}/action/', {
      params: { path: { id } },
      body: { key: crypto.randomUUID(), ...body },
    })
    if (result.data) return null
    const code = errorCode(result.error)
    if (code === 'stale_version' || code === 'invalid_state')
      return 'This appointment changed. The latest details are shown — check them and try again.'
    return errorMessage(
      result.error,
      'That action is no longer available. Check the latest appointment details.',
    )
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

export function dayInZone(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).format(new Date(value))
}

export function appointmentTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value))
}

export function appointmentClock(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value))
}

export function formatTimeZoneShort(timeZone: string) {
  try {
    return (
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        timeZoneName: 'short',
      })
        .formatToParts(new Date())
        .find((part) => part.type === 'timeZoneName')?.value ?? timeZone
    )
  } catch {
    return timeZone
  }
}

export function formatTimeZone(timeZone: string) {
  try {
    const now = new Date()
    const generic = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'longGeneric',
    })
      .formatToParts(now)
      .find((part) => part.type === 'timeZoneName')?.value
    const short = formatTimeZoneShort(timeZone)
    if (generic && !generic.startsWith('GMT') && generic !== short) {
      return `${generic} (${short})`
    }
    return short
  } catch {
    return timeZone
  }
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
      exclusions: z.string().trim().max(2000),
      dropoff_instructions: z.string().trim().max(2000),
      arrival_instructions: z.string().trim().max(2000),
      cancellation_hours: z.number().int().min(0).max(168),
      in_home_cancellation_hours: z.number().int().min(0).max(168),
      price_cents: z.number().int().min(100),
      duration_minutes: z.number().int().min(15).max(720),
      published: z.boolean(),
      offers_in_home: z.boolean(),
      buffer_before: z.number().int().min(0).max(180),
      buffer_after: z.number().int().min(0).max(180),
      version: z.number().int().optional(),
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
    if (result.data) return null
    if (errorCode(result.error) === 'stale_version')
      return 'Someone else saved this listing first. Reload to see their changes, then edit again.'
    const fields =
      (result.error as { fields?: Record<string, string[]> } | undefined)
        ?.fields ?? {}
    const problems = Object.values(fields).flat()
    return problems.length
      ? `Fix before saving: ${problems.join(' ')}`
      : errorMessage(result.error, 'The listing could not be saved.')
  })

export const providerCoverage = createServerFn()
  .validator(slug)
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.GET('/api/provider/{slug}/coverage/', {
      params: { path: { slug: data } },
    })
    if (!result.data) throw new Error('Coverage could not be loaded.')
    return result.data.zip_codes
  })

export const saveCoverage = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      slug,
      zip_codes: z.array(z.string().regex(/^\d{5}$/)).max(200),
    }),
  )
  .handler(async ({ data: { slug, zip_codes } }) => {
    const api = await sessionClient()
    const result = await api.PUT('/api/provider/{slug}/coverage/', {
      params: { path: { slug } },
      body: { zip_codes },
    })
    if (!result.data) throw new Error('Coverage could not be saved.')
    return result.data.zip_codes
  })

export const listingPreview = createServerFn()
  .validator(z.object({ provider: slug, listing: slug, first: day, last: day }))
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.GET(
      '/api/provider/{slug}/listings/{listing_slug}/preview/',
      {
        params: {
          path: { slug: data.provider, listing_slug: data.listing },
          query: { first: data.first, last: data.last },
        },
      },
    )
    if (result.response.status === 404) return null
    if (!result.data) throw new Error('The preview could not be loaded.')
    return result.data
  })

export const raiseIssue = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number(),
      kind: z.enum(['no_show', 'quality', 'payment', 'wrong_status', 'other']),
      description: z.string().trim().min(1).max(1000),
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/bookings/{id}/issues/', {
      params: { path: { id } },
      body,
    })
    return result.data
      ? { ok: true as const }
      : {
          ok: false as const,
          message: errorMessage(result.error, 'Your report could not be sent.'),
        }
  })

export const reportListing = createServerFn({ method: 'POST' })
  .validator(z.object({ slug, reason: z.string().trim().min(1).max(400) }))
  .handler(async ({ data: { slug, reason } }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/services/{slug}/report/', {
      params: { path: { slug } },
      body: { reason },
    })
    if (result.response.status === 401) return 'Sign in to report a listing.'
    return result.response.ok
      ? null
      : errorMessage(result.error, 'The report could not be sent.')
  })
