import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { errorMessage } from '@/lib/api/errors'
import { sessionClient } from '@/server/session.server'

export const staffQueues = [
  'applications',
  'reports',
  'bookings',
  'payments',
] as const
export type StaffQueue = (typeof staffQueues)[number]

export const staffSearch = z.object({
  queue: z.enum(staffQueues).default('applications').catch('applications'),
  show: z.enum(['open', 'all']).default('open').catch('open'),
  q: z.string().trim().max(60).optional().catch(undefined),
})

export const loadStaffQueue = createServerFn()
  .validator(staffSearch)
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const summary = await api.GET('/api/staff/marketplace/summary/')
    if (summary.response.status === 401)
      return { status: 'signed_out' as const }
    if (!summary.data) return { status: 'forbidden' as const }
    const all = data.show === 'all'
    const [applications, reports, bookings, payments] = await Promise.all([
      data.queue === 'applications'
        ? api.GET('/api/staff/marketplace/applications/', {
            params: { query: { status: 'submitted' } },
          })
        : null,
      data.queue === 'reports'
        ? api.GET('/api/staff/marketplace/reports/', {
            params: { query: { status: all ? 'resolved' : 'open' } },
          })
        : null,
      data.queue === 'bookings'
        ? api.GET('/api/staff/marketplace/bookings/', {
            params: {
              query: { queue: all ? 'all' : 'issues', q: data.q },
            },
          })
        : null,
      data.queue === 'payments'
        ? api.GET('/api/staff/marketplace/payments/', {
            params: { query: { queue: all ? 'all' : 'attention' } },
          })
        : null,
    ])
    return {
      status: 'ok' as const,
      summary: summary.data,
      applications: applications?.data ?? [],
      reports: reports?.data ?? [],
      bookings: bookings?.data ?? [],
      payments: payments?.data ?? [],
    }
  })

const note = z.string().trim().min(1).max(400)

export const decideApplication = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number(),
      decision: z.enum(['approved', 'returned', 'rejected']),
      reason: z.string().trim().max(2000),
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.POST(
      '/api/staff/marketplace/applications/{id}/decision/',
      { params: { path: { id } }, body },
    )
    return result.data
      ? null
      : errorMessage(result.error, 'The decision could not be saved.')
  })

export const resolveReport = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      kind: z.enum(['review', 'listing']),
      id: z.number(),
      action: z.enum(['hide', 'keep']),
      note,
    }),
  )
  .handler(async ({ data: { kind, id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.POST(
      '/api/staff/marketplace/reports/{kind}/{id}/resolve/',
      { params: { path: { kind, id } }, body },
    )
    return result.data
      ? null
      : errorMessage(result.error, 'The report could not be resolved.')
  })

export const staffBookingAction = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number(),
      action: z.enum(['cancel', 'reverse_completion', 'resolve_issue']),
      issue: z.number().optional(),
      note,
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.POST(
      '/api/staff/marketplace/bookings/{id}/action/',
      { params: { path: { id } }, body },
    )
    return result.data
      ? null
      : errorMessage(result.error, 'The appointment could not be updated.')
  })

export const staffPaymentAction = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      booking: z.number(),
      processor: z.boolean(),
      action: z.enum(['refund', 'payout']),
      amount_cents: z.number().int().positive().optional(),
      reason: z.string().trim().max(400).default(''),
      key: z.uuid(),
    }),
  )
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const params = { params: { path: { id: data.booking } } }
    if (data.processor && data.action === 'payout') {
      const result = await api.POST(
        '/api/bookings/{id}/stripe-transfer/',
        params,
      )
      return result.data
        ? null
        : errorMessage(
            result.error,
            'Stripe could not confirm the transfer. Check provider onboarding, then retry.',
          )
    }
    if (data.processor) {
      const result = await api.POST('/api/bookings/{id}/stripe-refund/', {
        ...params,
        body: {
          key: data.key,
          amount_cents: data.amount_cents ?? 0,
          reason: data.reason,
        },
      })
      return result.data
        ? null
        : errorMessage(
            result.error,
            'Stripe could not confirm the refund. Retry the same amount to resume it.',
          )
    }
    const result = await api.POST('/api/bookings/{id}/payment/', {
      ...params,
      body: {
        action: data.action,
        key: data.key,
        amount_cents: data.amount_cents,
        reason: data.reason || undefined,
      },
    })
    return result.data
      ? null
      : errorMessage(
          result.error,
          'That payment action could not be completed.',
        )
  })
