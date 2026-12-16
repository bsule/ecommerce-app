import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { Price } from '@/components/ProductCard'
import { shipStaffOrder, staffOrders } from '@/lib/staff'

export const Route = createFileRoute('/admin/orders')({
  validateSearch: z.object({
    page: z.number().int().positive().optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => staffOrders({ data: deps.page ?? 1 }),
  component: Orders,
})

function Orders() {
  const page = Route.useLoaderData()
  const router = useRouter()
  const [filter, setFilter] = useState('')
  const ship = useMutation({
    mutationFn: (number: string) => shipStaffOrder({ data: number }),
    onSuccess: () => router.invalidate(),
  })
  const orders = page.results.filter(
    (order) => !filter || order.status === filter,
  )
  return (
    <section className="collection">
      <h1>Orders</h1>
      <label className="stack-form">
        Status on this page
        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="">All statuses</option>
          {['pending', 'paid', 'shipped', 'delivered', 'cancelled'].map(
            (status) => (
              <option key={status}>{status}</option>
            ),
          )}
        </select>
      </label>
      {ship.error && <p role="alert">{ship.error.message}</p>}
      {!orders.length && <p>No matching orders.</p>}
      {orders.map((order) => (
        <details className="staff-order" key={order.number}>
          <summary>
            {order.number} · {order.status}
          </summary>
          <Price price={order.total} />
          <ul>
            {order.lines.map((line, index) => (
              <li key={index}>
                {line.quantity} × {line.name}
              </li>
            ))}
          </ul>
          {order.status === 'paid' && (
            <button
              type="button"
              className="button"
              disabled={ship.isPending}
              onClick={() => ship.mutate(order.number)}
            >
              Mark shipped
            </button>
          )}
        </details>
      ))}
      <nav className="pages" aria-label="Order pages">
        {page.previous && (
          <Link to="/admin/orders" search={{ page: page.page - 1 }}>
            Previous
          </Link>
        )}
        <span>
          Page {page.page} of {page.total_pages}
        </span>
        {page.next && (
          <Link to="/admin/orders" search={{ page: page.page + 1 }}>
            Next
          </Link>
        )}
      </nav>
    </section>
  )
}
