import {
  createFileRoute,
  Link,
  notFound,
  redirect,
} from '@tanstack/react-router'
import { Price } from '@/components/ProductCard'
import { getOrder, getSession } from '@/lib/commerce'

export const Route = createFileRoute('/order/$number')({
  beforeLoad: ({ location, params }) => {
    if ('payment_intent_client_secret' in location.search) {
      throw redirect({
        to: '/order/$number',
        params,
        search: {},
        replace: true,
      })
    }
  },
  loader: async ({ params }) => {
    if (!(await getSession()))
      throw redirect({
        to: '/login',
        search: { redirect: `/order/${params.number}` },
      })
    const order = await getOrder({ data: params.number })
    if (!order) throw notFound()
    return order
  },
  component: Order,
})

function Order() {
  const order = Route.useLoaderData()
  return (
    <main className="content collection">
      <Link to="/account">Your account</Link>
      <h1>Order {order.number}</h1>
      <p>Status: {order.status}</p>
      <section className="collection">
        <h2>Items</h2>
        {order.lines.map((line) => (
          <div className="cart-line" key={line.slug}>
            <span>
              {line.quantity} × {line.name}
            </span>
            <Price price={line.line_total} />
          </div>
        ))}
        <h2>Total</h2>
        <Price price={order.total} />
        {order.status === 'pending' && order.payment.brand === 'stripe' && (
          <Link
            className="button"
            to="/payment/$number"
            params={{ number: order.number }}
          >
            Continue payment
          </Link>
        )}
        {order.payment.last4 && (
          <p>
            Paid with {order.payment.brand} ending in {order.payment.last4}
          </p>
        )}
      </section>
      <Link className="button" to="/search" search={{}}>
        Continue shopping
      </Link>
    </main>
  )
}
