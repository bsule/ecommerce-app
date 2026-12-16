import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { ArrowLeft, Check, Clock3, MapPin } from 'lucide-react'
import { servicePrice, serviceQuery } from '@/lib/services'

export const Route = createFileRoute('/services/$slug')({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(serviceQuery(params.slug)),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.title ?? 'Service'} | Localstead` }],
  }),
  component: ServiceDetail,
})

function ServiceDetail() {
  const { slug } = Route.useParams()
  const { data } = useSuspenseQuery(serviceQuery(slug))
  return (
    <main className="market-main market-detail">
      <Link className="market-back" to="/services" hash="listings">
        <ArrowLeft size={17} /> Browse services
      </Link>
      <div className="market-detail-grid">
        <section>
          <p className="market-location">
            <MapPin size={16} />
            {data.neighborhood}
          </p>
          <h1>{data.title}</h1>
          <p>{data.description}</p>
          <h2>What’s included</h2>
          <ul>
            {data.scope
              .split('\n')
              .filter(Boolean)
              .map((line) => (
                <li key={line}>
                  <Check size={18} aria-hidden="true" />
                  {line}
                </li>
              ))}
          </ul>
        </section>
        <aside className="market-card market-booking-summary">
          <p className="market-provider">{data.provider}</p>
          <strong className="market-detail-price">
            {servicePrice.format(data.price_cents / 100)}
          </strong>
          <p className="market-duration">
            <Clock3 size={17} aria-hidden="true" />{' '}
            <span>{data.duration_minutes} min · Drop-off</span>
          </p>
          <Link
            className="market-button"
            to="/services/$slug/book"
            params={{ slug }}
          >
            Choose a time
          </Link>
        </aside>
      </div>
      <Outlet />
    </main>
  )
}
