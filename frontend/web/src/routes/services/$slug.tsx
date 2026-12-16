import { publicServiceReviews } from '@/lib/service-reviews'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { ArrowLeft, Check, Clock3, MapPin } from 'lucide-react'
import { servicePrice, serviceQuery } from '@/lib/services'

export const Route = createFileRoute('/services/$slug')({
  loader: async ({ context, params }) => {
    const service = await context.queryClient.ensureQueryData(
      serviceQuery(params.slug),
    )
    const reviews = await publicServiceReviews({ data: params.slug })
    return { title: service.title, reviews }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.title ?? 'Service'} | Localstead` }],
  }),
  component: ServiceDetail,
})

function ServiceDetail() {
  const { reviews } = Route.useLoaderData()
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
      <section className="market-listings">
        <h2>Workshop reviews</h2>
        {reviews?.count ? (
          <>
            <p>
              {reviews.average?.toFixed(1)} out of 5 · {reviews.count} verified
              reviews
            </p>
            <div className="market-grid">
              {reviews.reviews.map((review, index) => (
                <article key={index} className="market-card">
                  <strong>{review.rating} / 5</strong>
                  <p>Verified appointment</p>
                  {review.comment && <p>{review.comment}</p>}
                </article>
              ))}
            </div>
          </>
        ) : (
          <p>
            {reviews
              ? 'No verified reviews yet.'
              : 'Reviews are temporarily unavailable.'}
          </p>
        )}
      </section>
    </main>
  )
}
