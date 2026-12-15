import { createFileRoute } from '@tanstack/react-router'
import { Price } from '@/components/ProductCard'
import { staffStats } from '@/lib/staff'

export const Route = createFileRoute('/admin/')({
  loader: () => staffStats(),
  component: Dashboard,
})

function Dashboard() {
  const stats = Route.useLoaderData()
  return (
    <section className="collection">
      <h1>Store dashboard</h1>
      <dl className="products">
        <div>
          <dt>Revenue</dt>
          <dd>
            <Price price={stats.revenue} />
          </dd>
        </div>
        <div>
          <dt>Paid orders</dt>
          <dd>{stats.orders}</dd>
        </div>
        <div>
          <dt>Average order</dt>
          <dd>
            <Price price={stats.average_order} />
          </dd>
        </div>
      </dl>
      <h2>Top products</h2>
      {stats.top_products.length ? (
        <ul>
          {stats.top_products.map((product) => (
            <li key={product.id}>{product.name}</li>
          ))}
        </ul>
      ) : (
        <p>No sales yet.</p>
      )}
    </section>
  )
}
