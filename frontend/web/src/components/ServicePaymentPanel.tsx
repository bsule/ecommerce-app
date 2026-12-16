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
      action: z.enum(['charge', 'decline']),
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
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

const payoutLabels: Record<string, string> = {
  none: 'not paid out yet',
  pending: 'transfer in progress',
  paid: 'paid',
  failed: 'transfer failed — staff are retrying',
  reversed: 'transfer reversed',
}

export function ServicePaymentPanel({
  booking,
  provider,
}: {
  booking: components['schemas']['BookingSummary']
  provider: boolean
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
  const change = (action: 'charge' | 'decline') =>
    mutation.mutate({
      data: { id: booking.id, key: crypto.randomUUID(), action },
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
            {servicePrice.format(payment.refunded_cents / 100)}
            {provider && (
              <>
                {' '}
                · Platform fee{' '}
                {servicePrice.format(payment.platform_fee_cents / 100)} · Paid
                to you {servicePrice.format(payment.paid_out_cents / 100)} (
                {payoutLabels[payment.payout_status] ?? payment.payout_status})
              </>
            )}
          </p>
        ) : (
          <p>No real money moves in sandbox mode.</p>
        )}
        {!provider && payment?.charge_failure && (
          <p role="alert">{payment.charge_failure}</p>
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
        {(mutation.data || mutation.isError) && (
          <p role="alert">
            {mutation.data ?? 'Payment is temporarily unavailable.'}
          </p>
        )}
      </div>
    </details>
  )
}
