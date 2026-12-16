import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from '@stripe/react-stripe-js'
import { loadStripe } from '@stripe/stripe-js'
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { Price } from '@/components/ProductCard'
import {
  getPaymentConfig,
  getSession,
  resumeStripePayment,
} from '@/lib/commerce'

export const Route = createFileRoute('/payment/$number')({
  ssr: false,
  loader: async ({ params }) => {
    if (!(await getSession()))
      throw redirect({
        to: '/login',
        search: { redirect: `/payment/${params.number}` },
      })
    const [payment, config] = await Promise.all([
      resumeStripePayment({ data: params.number }),
      getPaymentConfig(),
    ])
    if (!payment || config.provider !== 'stripe')
      throw redirect({ to: '/order/$number', params })
    return { ...payment, publishableKey: config.publishable_key }
  },
  component: Payment,
})

function Payment() {
  const { order, client_secret, publishableKey } = Route.useLoaderData()
  const stripe = useMemo(() => loadStripe(publishableKey), [publishableKey])
  return (
    <main className="content collection">
      <h1>Stripe test payment</h1>
      <p>Order {order.number}</p>
      <Price price={order.total} />
      <Elements stripe={stripe} options={{ clientSecret: client_secret }}>
        <PaymentForm number={order.number} />
      </Elements>
    </main>
  )
}

function PaymentForm({ number }: { number: string }) {
  const stripe = useStripe()
  const elements = useElements()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const orderPath = `/order/${encodeURIComponent(number)}`
  return (
    <form
      className="stack-form"
      onSubmit={async (event) => {
        event.preventDefault()
        if (!stripe || !elements || busy) return
        setBusy(true)
        setError('')
        try {
          const result = await stripe.confirmPayment({
            elements,
            confirmParams: {
              return_url: new URL(orderPath, window.location.origin).href,
            },
            redirect: 'if_required',
          })
          if (result.error)
            setError(result.error.message ?? 'Payment could not be confirmed.')
          else
            await navigate({
              to: '/order/$number',
              params: { number },
              replace: true,
            })
        } catch {
          setError(
            'Payment status is unavailable. Check your order before submitting again.',
          )
        } finally {
          setBusy(false)
        }
      }}
    >
      <PaymentElement />
      {error && <p role="alert">{error}</p>}
      <button
        className="button"
        type="submit"
        disabled={!stripe || !elements || busy}
      >
        {busy ? 'Confirming…' : 'Confirm test payment'}
      </button>
      <Link to="/order/$number" params={{ number }}>
        Back to order
      </Link>
    </form>
  )
}
