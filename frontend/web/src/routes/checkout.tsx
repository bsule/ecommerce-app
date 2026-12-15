import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { Price } from '@/components/ProductCard'
import {
  beginStripePayment,
  getPaymentConfig,
  getQuote,
  getSession,
  placeOrder,
} from '@/lib/commerce'

export const Route = createFileRoute('/checkout')({
  ssr: 'data-only',
  loader: async () => {
    const user = await getSession()
    if (!user)
      throw redirect({ to: '/login', search: { redirect: '/checkout' } })
    const [result, payment] = await Promise.all([
      getQuote(),
      getPaymentConfig(),
    ])
    if (!result.quote) throw redirect({ to: '/cart' })
    return { user, quote: result.quote, provider: payment.provider }
  },
  component: Checkout,
})

function Checkout() {
  const { user, quote, provider } = Route.useLoaderData()
  const [key] = useState(() => crypto.randomUUID())
  const navigate = Route.useNavigate()
  const client = useQueryClient()
  const submit = useMutation({
    mutationFn: (form: FormData) => {
      const value = (field: string) => String(form.get(field) ?? '').trim()
      const details = {
        key,
        email: value('email'),
        shipping_address: {
          full_name: value('full_name'),
          line1: value('line1'),
          line2: value('line2'),
          city: value('city'),
          region: value('region'),
          postal_code: value('postal_code'),
          country: value('country').toUpperCase(),
        },
      }
      if (provider === 'stripe') return beginStripePayment({ data: details })
      return placeOrder({
        data: {
          ...details,
          payment: {
            card_number: value('card_number').replaceAll(/\s/g, ''),
            exp_month: Number(value('exp_month')),
            exp_year: Number(value('exp_year')),
            cvc: value('cvc'),
            name_on_card: value('name_on_card'),
          },
        },
      })
    },
    onSuccess: async (result) => {
      if (!result.order) return
      client.removeQueries({ queryKey: ['cart'] })
      await navigate({
        to: provider === 'stripe' ? '/payment/$number' : '/order/$number',
        params: { number: result.order.number },
        replace: true,
      })
    },
  })

  return (
    <main className="content collection">
      <h1>Checkout</h1>
      <div className="detail">
        <form
          className="stack-form"
          onSubmit={(event) => {
            event.preventDefault()
            submit.mutate(new FormData(event.currentTarget))
          }}
        >
          <fieldset disabled={submit.isPending}>
            <legend>Contact</legend>
            <label>
              Email
              <input
                required
                type="email"
                name="email"
                defaultValue={user.email}
                autoComplete="email"
              />
            </label>
            <legend>Shipping</legend>
            <label>
              Full name
              <input
                required
                name="full_name"
                defaultValue={[user.first_name, user.last_name]
                  .filter(Boolean)
                  .join(' ')}
                autoComplete="shipping name"
              />
            </label>
            <label>
              Street address
              <input
                required
                name="line1"
                autoComplete="shipping address-line1"
              />
            </label>
            <label>
              Apartment or suite
              <input name="line2" autoComplete="shipping address-line2" />
            </label>
            <label>
              City
              <input
                required
                name="city"
                autoComplete="shipping address-level2"
              />
            </label>
            <label>
              State or region
              <input
                required
                name="region"
                autoComplete="shipping address-level1"
              />
            </label>
            <label>
              Postal code
              <input
                required
                name="postal_code"
                autoComplete="shipping postal-code"
              />
            </label>
            <label>
              Country code
              <input
                required
                name="country"
                maxLength={2}
                minLength={2}
                defaultValue="US"
                autoComplete="shipping country"
              />
            </label>
            {provider === 'mock' ? (
              <>
                <legend>Mock payment</legend>
                <p>
                  Use test card 4242 4242 4242 4242 with a future expiration
                  date and any three-digit security code.
                </p>
                <label>
                  Name on card
                  <input required name="name_on_card" />
                </label>
                <label>
                  Card number
                  <input
                    required
                    name="card_number"
                    inputMode="numeric"
                    maxLength={23}
                  />
                </label>
                <label>
                  Expiration month
                  <input
                    required
                    name="exp_month"
                    type="number"
                    min={1}
                    max={12}
                  />
                </label>
                <label>
                  Expiration year
                  <input
                    required
                    name="exp_year"
                    type="number"
                    min={2026}
                    max={9999}
                  />
                </label>
                <label>
                  Security code
                  <input
                    required
                    name="cvc"
                    inputMode="numeric"
                    pattern="[0-9]{3,4}"
                  />
                </label>
              </>
            ) : (
              <p>Continue to Stripe to enter test card details.</p>
            )}
            {(submit.data?.error || submit.error) && (
              <p role="alert">
                {submit.data?.error ?? 'Check your checkout details.'}
              </p>
            )}
            <button type="submit" className="button">
              {submit.isPending
                ? 'Preparing order…'
                : provider === 'stripe'
                  ? 'Continue to payment'
                  : 'Place order'}
            </button>
          </fieldset>
        </form>
        <section>
          <h2>Order summary</h2>
          <dl>
            {(['subtotal', 'shipping', 'tax', 'total'] as const).map(
              (field) => (
                <div key={field}>
                  <dt className="capitalize">{field}</dt>
                  <dd>
                    <Price price={quote[field]} />
                  </dd>
                </div>
              ),
            )}
          </dl>
        </section>
      </div>
    </main>
  )
}
