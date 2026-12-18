import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  notFound,
  redirect,
} from '@tanstack/react-router'
import {
  ArrowLeft,
  CalendarCheck2,
  Check,
  Clock3,
  Globe,
  MapPin,
  X,
} from 'lucide-react'
import {
  appointmentClock,
  dayKey,
  formatTimeZone,
  listingPreview,
} from '@/lib/appointments'
import { servicePrice } from '@/lib/services'
import { getSession } from '@/lib/commerce'

export const Route = createFileRoute(
  '/services/workspace/$provider_/preview/$listing',
)({
  loader: async ({ params }) => {
    if (!(await getSession()))
      throw redirect({
        to: '/services/login',
        search: {
          redirect: `/services/workspace/${encodeURIComponent(params.provider)}`,
        },
      })
    const today = dayKey(0)
    const preview = await listingPreview({
      data: {
        provider: params.provider,
        listing: params.listing,
        first: today,
        last: today,
      },
    })
    if (!preview) throw notFound()
    return { preview, today: dayKey(0, preview.timezone) }
  },
  head: () => ({ meta: [{ title: 'Listing preview | Localstead' }] }),
  component: Preview,
})

function Preview() {
  const { preview, today } = Route.useLoaderData()
  const params = Route.useParams()
  const { listing } = preview
  const [day, setDay] = useState(today)
  const slots = useQuery({
    queryKey: ['listing-preview', params.provider, params.listing, day],
    queryFn: () =>
      listingPreview({
        data: {
          provider: params.provider,
          listing: params.listing,
          first: day,
          last: day,
        },
      }),
  })
  return (
    <main className="market-main market-detail">
      <Link
        className="market-back"
        to="/services/workspace/$provider"
        params={{ provider: params.provider }}
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to workspace
      </Link>
      <div className="market-preview-banners">
        <p role="note" className="market-banner market-banner-ok">
          Preview — this is what customers see. Booking is disabled here.
        </p>
        {preview.problems.length > 0 && (
          <section
            className="market-banner market-preview-problems"
            aria-label="Before publishing"
          >
            <h2>Fix before publishing</h2>
            <ul>
              {preview.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <div className="market-detail-grid">
        <div className="market-detail-body">
          <header className="market-detail-intro">
            <p className="market-location">
              <MapPin size={15} aria-hidden="true" />
              {listing.neighborhood}
            </p>
            <h1>{listing.title}</h1>
            <p className="market-detail-lead">{listing.description}</p>
          </header>
          <section className="market-detail-section">
            <h2>What’s included</h2>
            <ul className="market-detail-list">
              {listing.scope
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
          {listing.exclusions && (
            <section className="market-detail-section">
              <h2>Not included</h2>
              <ul className="market-detail-list market-detail-list-excluded">
                {listing.exclusions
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
            <h2>Terms</h2>
            <ul className="market-detail-list market-detail-list-muted">
              <li>
                <span className="market-detail-icon" aria-hidden="true">
                  <Clock3 size={15} />
                </span>
                <span>
                  Free cancellation until {listing.cancellation_hours} hours
                  before the start.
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
                <span>
                  All times are shown in {formatTimeZone(preview.timezone)}.
                </span>
              </li>
            </ul>
          </section>
        </div>
        <aside className="market-detail-side">
          <div className="market-card market-booking-summary">
            <div className="market-booking-head">
              <p className="market-provider">{listing.provider}</p>
            </div>
            <strong className="market-detail-price">
              {servicePrice.format(listing.price_cents / 100)}
            </strong>
            <div className="market-booking-meta">
              <p className="market-duration">
                <Clock3 size={16} aria-hidden="true" />
                <span>
                  {listing.duration_minutes} min · Drop-off
                  {listing.offers_in_home ? ' · In-home by quote' : ''}
                </span>
              </p>
            </div>
          </div>
        </aside>
      </div>
      <section className="market-card market-book-panel">
        <h2>Times customers can book</h2>
        <label>
          Date
          <input
            type="date"
            value={day}
            min={today}
            onChange={(event) => setDay(event.target.value)}
          />
        </label>
        <div aria-live="polite">
          {slots.isFetching && <p role="status">Checking times…</p>}
          {slots.data && slots.data.starts.length === 0 && (
            <p>No bookable times on this date.</p>
          )}
          {slots.data && slots.data.starts.length > 0 && (
            <ul className="market-slots">
              {slots.data.starts.map((start) => (
                <li key={start}>{appointmentClock(start, preview.timezone)}</li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </main>
  )
}
