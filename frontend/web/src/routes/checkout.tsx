import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { useRef, useState } from 'react'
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
  const [step, setStep] = useState(0)
  const fields = useRef<HTMLFieldSetElement>(null)

  function validStep() {
    const invalid =
      fields.current?.querySelector<HTMLInputElement>('input:invalid')
    if (invalid) {
      invalid.reportValidity()
      return false
    }
    return true
  }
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
      await client.resetQueries({ queryKey: ['cart'] })
      await navigate({
        to:
          provider === 'stripe' ? '/payment/$number' : '/confirmation/$number',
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
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (!validStep()) return
            if (step < 2) setStep(step + 1)
            else submit.mutate(new FormData(event.currentTarget))
          }}
        >
          <ol className="checkout-progress" aria-label="Checkout steps">
            {['Contact', 'Shipping', 'Payment'].map((label, index) => (
              <li
                key={label}
                aria-current={step === index ? 'step' : undefined}
              >
                <button
                  type="button"
                  disabled={index >= step || submit.isPending}
                  onClick={() => setStep(index)}
                >
                  {label}
                </button>
              </li>
            ))}
          </ol>
          <fieldset
            disabled={submit.isPending}
            className="checkout-step"
            hidden={step !== 0}
            ref={step === 0 ? fields : undefined}
          >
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
          </fieldset>
          <fieldset
            disabled={submit.isPending}
            className="checkout-step"
            hidden={step !== 1}
            ref={step === 1 ? fields : undefined}
          >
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
          </fieldset>
          <fieldset
            disabled={submit.isPending}
            className="checkout-step"
            hidden={step !== 2}
            ref={step === 2 ? fields : undefined}
          >
            <legend>
              {provider === 'mock' ? 'Mock payment' : 'Stripe payment'}
            </legend>
            {provider === 'mock' ? (
              <>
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
          </fieldset>
          {step < 2 ? (
            <button type="submit" className="button">
              {step === 0 ? 'Continue to shipping' : 'Continue to payment'}
            </button>
          ) : (
            <button
              type="submit"
              className="button"
              disabled={submit.isPending}
            >
              {submit.isPending
                ? 'Preparing order…'
                : provider === 'stripe'
                  ? 'Continue to payment'
                  : 'Place order'}
            </button>
          )}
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
