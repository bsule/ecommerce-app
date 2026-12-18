import { publicServiceReviews } from '@/lib/service-reviews'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { ArrowLeft, Check, Clock3, MapPin, X } from 'lucide-react'
import { appointmentTime, reportListing } from '@/lib/appointments'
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
          {data.exclusions && (
            <>
              <h2>Not included</h2>
              <ul>
                {data.exclusions
                  .split('\n')
                  .filter(Boolean)
                  .map((line) => (
                    <li key={line}>
                      <X size={18} aria-hidden="true" />
                      {line}
                    </li>
                  ))}
              </ul>
            </>
          )}
          <h2>Terms</h2>
          <ul>
            <li>
              Free cancellation until {data.cancellation_hours} hours before the
              start.
            </li>
            <li>
              Requests are confirmed by the provider within 24 hours, or before
              the start if sooner.
            </li>
            <li>All times are shown in {data.timezone}.</li>
          </ul>
        </section>
        <aside className="market-card market-booking-summary">
          <p className="market-provider">{data.provider}</p>
          {data.rating_count > 0 && (
            <p>
              ★ {data.rating_average?.toFixed(1)} · {data.rating_count} verified{' '}
              {data.rating_count === 1 ? 'review' : 'reviews'}
            </p>
          )}
          <strong className="market-detail-price">
            {servicePrice.format(data.price_cents / 100)}
          </strong>
          <p className="market-duration">
            <Clock3 size={17} aria-hidden="true" />{' '}
            <span>
              {data.duration_minutes} min · Drop-off
              {data.offers_in_home ? ' · In-home by quote' : ''}
            </span>
          </p>
          {data.earliest_start && (
            <p>
              Next opening {appointmentTime(data.earliest_start, data.timezone)}
            </p>
          )}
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
      <ReportListing slug={slug} />
      <section className="market-listings">
        <h2>Workshop reviews</h2>
        {reviews?.count ? (
          <>
            <p>
              Workshop: {reviews.average?.toFixed(1)} out of 5 from{' '}
              {reviews.count} verified{' '}
              {reviews.count === 1 ? 'review' : 'reviews'}.{' '}
              {reviews.service_count
                ? `This service: ${reviews.service_average?.toFixed(1)} out of 5 from ${reviews.service_count}.`
                : 'No reviews for this specific service yet.'}
            </p>
            <div className="market-grid">
              {reviews.reviews.map((review, index) => (
                <article key={index} className="market-card">
                  <strong>{review.rating} / 5</strong>
                  <p className="market-card-detail">
                    Verified appointment ·{' '}
                    {review.this_service ? 'This service' : review.service}
                  </p>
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

function ReportListing({ slug }: { slug: string }) {
  const report = useMutation({ mutationFn: reportListing })
  return (
    <details className="market-listing-editor">
      <summary>Report this listing</summary>
      {report.isSuccess && report.data === null ? (
        <p role="status">Thanks. Staff will review this listing.</p>
      ) : (
        <form
          className="market-book-panel"
          onSubmit={(event) => {
            event.preventDefault()
            const reason = String(
              new FormData(event.currentTarget).get('reason'),
            )
            report.mutate({ data: { slug, reason } })
          }}
        >
          <label>
            What’s wrong with this listing?
            <textarea name="reason" required maxLength={400} />
          </label>
          <button className="market-button" disabled={report.isPending}>
            Send report
          </button>
          {report.data && <p role="alert">{report.data}</p>}
        </form>
      )}
    </details>
  )
}
