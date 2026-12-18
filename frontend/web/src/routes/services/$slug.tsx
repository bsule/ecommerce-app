import { publicServiceReviews } from '@/lib/service-reviews'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Outlet, useMatch } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarCheck2,
  CalendarDays,
  Check,
  Clock3,
  Globe,
  MapPin,
  Star,
  Store,
  X,
} from 'lucide-react'
import {
  appointmentTime,
  formatTimeZone,
  reportListing,
} from '@/lib/appointments'
import { servicePrice, serviceQuery, servicesQuery } from '@/lib/services'

export const Route = createFileRoute('/services/$slug')({
  loader: async ({ context, params }) => {
    const service = await context.queryClient.ensureQueryData(
      serviceQuery(params.slug),
    )
    const [reviews] = await Promise.all([
      publicServiceReviews({ data: params.slug }),
      context.queryClient.ensureQueryData(
        servicesQuery({ q: service.provider }),
      ),
    ])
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
  const { data: providerListings } = useSuspenseQuery(
    servicesQuery({ q: data.provider }),
  )
  const otherServices = providerListings.results.filter(
    (item) => item.provider_slug === data.provider_slug && item.slug !== slug,
  )
  const isBooking = Boolean(
    useMatch({ from: '/services/$slug/book', shouldThrow: false }),
  )
  const friendlyZone = formatTimeZone(data.timezone)
  return (
    <main className="market-main market-detail">
      <Link className="market-back" to="/services" hash="listings">
        <ArrowLeft size={16} aria-hidden="true" /> Browse services
      </Link>
      <div className="market-detail-grid">
        <div className="market-detail-body">
          <header className="market-detail-intro">
            <p className="market-location">
              <MapPin size={15} aria-hidden="true" />
              {data.neighborhood}
            </p>
            <h1>{data.title}</h1>
            <p className="market-detail-lead">{data.description}</p>
          </header>
          {isBooking && (
            <div id="book" className="market-detail-booking">
              <Outlet />
            </div>
          )}
          <section className="market-detail-section">
            <h2>What’s included</h2>
            <ul className="market-detail-list">
              {data.scope
                .split('\n')
                .filter(Boolean)
                .map((line) => (
                  <li key={line}>
                    <span className="market-detail-icon" aria-hidden="true">
                      <Check size={15} />
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
            </ul>
          </section>
          {data.exclusions && (
            <section className="market-detail-section">
              <h2>Not included</h2>
              <ul className="market-detail-list market-detail-list-excluded">
                {data.exclusions
                  .split('\n')
                  .filter(Boolean)
                  .map((line) => (
                    <li key={line}>
                      <span className="market-detail-icon" aria-hidden="true">
                        <X size={15} />
                      </span>
                      <span>{line}</span>
                    </li>
                  ))}
              </ul>
            </section>
          )}
          <section className="market-detail-section">
            <h2>About {data.provider}</h2>
            <dl className="market-workshop-facts">
              <div>
                <dt>Workshop</dt>
                <dd>
                  <Store size={15} aria-hidden="true" />
                  <span>
                    {data.provider} · {data.neighborhood}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Category</dt>
                <dd>{data.category}</dd>
              </div>
              <div>
                <dt>Service options</dt>
                <dd>
                  Workshop drop-off
                  {data.offers_in_home ? ' · In-home by quote' : ''}
                </dd>
              </div>
              <div>
                <dt>Track record</dt>
                <dd>
                  {data.rating_count > 0
                    ? `${data.rating_average?.toFixed(1)} / 5 from ${data.rating_count} verified ${data.rating_count === 1 ? 'review' : 'reviews'}`
                    : 'Verified San Francisco pilot workshop'}
                </dd>
              </div>
            </dl>
            <div className="market-workshop-links">
              <Link
                to="/services"
                search={{ category: data.category }}
                hash="listings"
                className="market-button-quiet"
              >
                <span>Browse more {data.category.toLowerCase()}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
              {data.offers_in_home && (
                <Link
                  to="/services/jobs"
                  search={{ category: data.category }}
                  className="market-button-quiet"
                >
                  <span>Request an in-home quote</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              )}
            </div>
          </section>
          <section className="market-detail-section">
            <h2>Terms</h2>
            <ul className="market-detail-list market-detail-list-muted">
              <li>
                <span className="market-detail-icon" aria-hidden="true">
                  <Clock3 size={15} />
                </span>
                <span>
                  Free cancellation until {data.cancellation_hours} hours before
                  the start.
                </span>
              </li>
              <li>
                <span className="market-detail-icon" aria-hidden="true">
                  <CalendarCheck2 size={15} />
                </span>
                <span>
                  Requests are confirmed by the provider within 24 hours, or
                  before the start if sooner.
                </span>
              </li>
              <li>
                <span className="market-detail-icon" aria-hidden="true">
                  <Globe size={15} />
                </span>
                <span>All times are shown in {friendlyZone}.</span>
              </li>
            </ul>
          </section>
        </div>
        <aside className="market-detail-side">
          <div className="market-card market-booking-summary">
            <div className="market-booking-head">
              <p className="market-provider">{data.provider}</p>
              {data.rating_count > 0 && (
                <p className="market-booking-rating">
                  <Star size={14} aria-hidden="true" />
                  <span>
                    {data.rating_average?.toFixed(1)} · {data.rating_count}{' '}
                    verified {data.rating_count === 1 ? 'review' : 'reviews'}
                  </span>
                </p>
              )}
            </div>
            <strong className="market-detail-price">
              {servicePrice.format(data.price_cents / 100)}
            </strong>
            <div className="market-booking-meta">
              <p className="market-duration">
                <Clock3 size={16} aria-hidden="true" />
                <span>
                  {data.duration_minutes} min · Drop-off
                  {data.offers_in_home ? ' · In-home by quote' : ''}
                </span>
              </p>
              {data.earliest_start && (
                <p className="market-duration">
                  <CalendarDays size={16} aria-hidden="true" />
                  <span>
                    Next opening{' '}
                    {appointmentTime(data.earliest_start, data.timezone)}
                  </span>
                </p>
              )}
            </div>
            {isBooking ? (
              <Link
                className="market-button-quiet"
                to="/services/$slug"
                params={{ slug }}
              >
                Hide time picker
              </Link>
            ) : (
              <Link
                className="market-button"
                to="/services/$slug/book"
                params={{ slug }}
                hash="book"
              >
                Choose a time
              </Link>
            )}
            {data.offers_in_home && (
              <p className="market-booking-quote">
                Prefer in-home service?{' '}
                <Link to="/services/jobs" search={{ category: data.category }}>
                  Request a quote
                </Link>
              </p>
            )}
          </div>
          <ReportListing slug={slug} />
        </aside>
      </div>
      <section className="market-detail-reviews">
        <div className="market-reviews-head">
          <h2>Workshop reviews</h2>
          {reviews?.count ? (
            <p className="market-reviews-summary">
              Workshop: {reviews.average?.toFixed(1)} out of 5 from{' '}
              {reviews.count} verified{' '}
              {reviews.count === 1 ? 'review' : 'reviews'}.{' '}
              {reviews.service_count
                ? `This service: ${reviews.service_average?.toFixed(1)} out of 5 from ${reviews.service_count}.`
                : 'No reviews for this specific service yet.'}
            </p>
          ) : null}
        </div>
        {reviews?.count ? (
          <div className="market-grid">
            {reviews.reviews.map((review, index) => (
              <article key={index} className="market-card">
                <strong className="market-review-rating">
                  <Star size={14} aria-hidden="true" />
                  <span>{review.rating} / 5</span>
                </strong>
                <p className="market-card-detail">
                  Verified appointment ·{' '}
                  {review.this_service ? 'This service' : review.service}
                </p>
                {review.comment && <p>{review.comment}</p>}
              </article>
            ))}
          </div>
        ) : (
          <p className="market-muted-card">
            {reviews
              ? 'No verified reviews yet.'
              : 'Reviews are temporarily unavailable.'}
          </p>
        )}
      </section>
      {otherServices.length > 0 && (
        <section className="market-detail-more">
          <div className="market-more-head">
            <h2>More from {data.provider}</h2>
            <Link to="/services" search={{ q: data.provider }} hash="listings">
              See all from {data.provider}
            </Link>
          </div>
          <div className="market-grid">
            {otherServices.slice(0, 3).map((item) => (
              <Link
                key={item.slug}
                className="market-card"
                to="/services/$slug"
                params={{ slug: item.slug }}
              >
                <div className="market-card-top">
                  <p className="market-provider">
                    {item.category} · {item.neighborhood}
                  </p>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </div>
                <h2>{item.title}</h2>
                <p className="market-description">{item.description}</p>
                <div className="market-card-meta">
                  <strong>{servicePrice.format(item.price_cents / 100)}</strong>
                  <span>
                    <Clock3 size={14} aria-hidden="true" />{' '}
                    {item.duration_minutes} min
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}

function ReportListing({ slug }: { slug: string }) {
  const report = useMutation({ mutationFn: reportListing })
  return (
    <details className="market-listing-editor market-report-listing">
      <summary>Report this listing</summary>
      {report.isSuccess && report.data === null ? (
        <p role="status">Thanks. Staff will review this listing.</p>
      ) : (
        <form
          className="market-report-form"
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
