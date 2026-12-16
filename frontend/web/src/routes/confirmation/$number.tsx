import {
  createFileRoute,
  Link,
  notFound,
  redirect,
} from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'
import { Price } from '@/components/ProductCard'
import { getOrder, getSession } from '@/lib/commerce'

export const Route = createFileRoute('/confirmation/$number')({
  loader: async ({ params }) => {
    if (!(await getSession()))
      throw redirect({
        to: '/login',
        search: { redirect: `/confirmation/${params.number}` },
      })
    const order = await getOrder({ data: params.number })
    if (!order) throw notFound()
    if (!['paid', 'shipped', 'delivered'].includes(order.status ?? ''))
      throw redirect({ to: '/order/$number', params })
    return order
  },
  head: () => ({
    meta: [
      { name: 'robots', content: 'noindex' },
      { title: 'Order confirmation | Ecom' },
    ],
  }),
  component: Confirmation,
})

function Confirmation() {
  const order = Route.useLoaderData()
  return (
    <main className="content collection">
      <CircleCheck size={36} aria-hidden="true" />
      <h1>Order {order.number} confirmed</h1>
      <p>Your payment was approved.</p>
      <section className="collection">
        <h2>Total</h2>
        <Price price={order.total} />
      </section>
      <div className="category-nav">
        <Link
          className="button"
          to="/order/$number"
          params={{ number: order.number }}
        >
          View order details
        </Link>
        <Link to="/search" search={{}}>
          Continue shopping
        </Link>
      </div>
    </main>
  )
}
