import { useMutation } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'
import { servicePrice } from '@/lib/services'
import type { components } from '@/lib/api/schema.gen'

const updatePayment = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number().int(),
      key: z.uuid(),
      action: z.enum(['charge', 'decline', 'refund', 'payout']),
      processor: z.boolean(),
      amount_cents: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ data: { id, processor, ...body } }) => {
    const api = await sessionClient()
    if (processor && body.action === 'payout') {
      const transfer = await api.POST('/api/bookings/{id}/stripe-transfer/', {
        params: { path: { id } },
      })
      return transfer.data
        ? null
        : 'Stripe could not confirm the transfer. Check provider onboarding, then retry.'
    }
    if (processor && body.action === 'refund' && body.amount_cents) {
      const refund = await api.POST('/api/bookings/{id}/stripe-refund/', {
        params: { path: { id } },
        body: { key: body.key, amount_cents: body.amount_cents },
      })
      return refund.data
        ? null
        : 'Stripe could not confirm the refund. Retry the same amount to resume it.'
    }
    const result = await api.POST('/api/bookings/{id}/payment/', {
      params: { path: { id } },
      body,
    })
    if (result.response.status === 402)
      return 'Sandbox payment declined. You can try again.'
    if (!result.data)
      return 'That payment action could not be completed. Check the appointment and balance.'
    return null
  })

const startStripeCheckout = createServerFn({ method: 'POST' })
  .validator(z.number().int())
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/bookings/{id}/stripe-checkout/', {
      params: { path: { id: data } },
    })
    if (!result.data)
      throw new Error('Stripe test checkout could not be started.')
    return result.data.url
  })

export function ServicePaymentPanel({
  booking,
  provider,
  staff,
}: {
  booking: components['schemas']['BookingSummary']
  provider: boolean
  staff: boolean
}) {
  const router = useRouter()
  const payment = booking.payment
  const mutation = useMutation({
    mutationFn: updatePayment,
    onSuccess: () => router.invalidate(),
  })
  const checkout = useMutation({
    mutationFn: startStripeCheckout,
    onSuccess: (url) => window.location.assign(url),
  })
  const change = (
    action: 'charge' | 'decline' | 'refund' | 'payout',
    amount_cents?: number,
  ) =>
    mutation.mutate({
      data: {
        id: booking.id,
        key: crypto.randomUUID(),
        action,
        amount_cents,
        processor: Boolean(payment?.processor_checkout),
      },
    })
  const canCharge =
    !provider &&
    booking.price_cents > 0 &&
    !payment?.captured_cents &&
    (booking.status === 'confirmed' || booking.status === 'completed')
  if (!canCharge && !payment?.captured_cents) return null
  return (
    <details className="market-listing-editor">
      <summary>
        Sandbox payment · {servicePrice.format(booking.price_cents / 100)}
      </summary>
      <div className="market-book-panel">
        {payment?.captured_cents ? (
          <p>
            Paid {servicePrice.format(payment.captured_cents / 100)} · Refunded{' '}
            {servicePrice.format(payment.refunded_cents / 100)} · Paid out{' '}
            {servicePrice.format(payment.paid_out_cents / 100)}
          </p>
        ) : (
          <p>No real money moves in sandbox mode.</p>
        )}
        {payment?.latest_refund_status && (
          <p>Latest Stripe refund: {payment.latest_refund_status}</p>
        )}
        {canCharge && booking.stripe_checkout_enabled && (
          <div className="market-actions">
            <button
              className="market-button"
              disabled={checkout.isPending}
              onClick={() => checkout.mutate({ data: booking.id })}
            >
              Open Stripe test checkout
            </button>
            {checkout.isError && (
              <p role="alert">Stripe test checkout could not be started.</p>
            )}
          </div>
        )}
        {canCharge && !booking.stripe_checkout_enabled && (
          <div className="market-actions">
            <button
              className="market-button"
              disabled={mutation.isPending}
              onClick={() => change('charge')}
            >
              Pay in sandbox
            </button>
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => change('decline')}
            >
              Simulate decline
            </button>
          </div>
        )}
        {staff &&
          payment &&
          payment.captured_cents > payment.refunded_cents &&
          !payment.paid_out_cents && (
            <>
              <form
                className="market-actions"
                onSubmit={(event) => {
                  event.preventDefault()
                  const amount = Number(
                    new FormData(event.currentTarget).get('refund'),
                  )
                  change('refund', Math.round(amount * 100))
                }}
              >
                <label>
                  Refund amount (USD)
                  <input
                    name="refund"
                    type="number"
                    min="0.01"
                    max={
                      (payment.captured_cents - payment.refunded_cents) / 100
                    }
                    step="0.01"
                    required
                  />
                </label>
                <button className="market-button" disabled={mutation.isPending}>
                  Refund
                </button>
              </form>
              {booking.status === 'completed' &&
                !payment.processor_checkout && (
                  <button
                    className="market-button"
                    disabled={mutation.isPending}
                    onClick={() => change('payout')}
                  >
                    {payment.processor_checkout
                      ? 'Send Stripe test transfer'
                      : 'Record sandbox payout'}
                  </button>
                )}
            </>
          )}
        {(mutation.data || mutation.isError) && (
          <p role="alert">
            {mutation.data ?? 'Payment is temporarily unavailable.'}
          </p>
        )}
      </div>
    </details>
  )
}
