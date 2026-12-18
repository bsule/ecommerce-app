import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  notFound,
  redirect,
} from '@tanstack/react-router'
import { Check, X } from 'lucide-react'
import { appointmentTime, dayKey, listingPreview } from '@/lib/appointments'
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
        Back to workspace
      </Link>
      <p role="note" className="market-card">
        Preview — this is what customers see. Booking is disabled here.
      </p>
      {preview.problems.length > 0 && (
        <section className="market-card" aria-label="Before publishing">
          <h2>Fix before publishing</h2>
          <ul>
            {preview.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="market-detail-grid">
        <section>
          <p className="market-location">{listing.neighborhood}</p>
          <h1>{listing.title}</h1>
          <p>{listing.description}</p>
          <h2>What’s included</h2>
          <ul>
            {listing.scope
              .split('\n')
              .filter(Boolean)
              .map((line) => (
                <li key={line}>
                  <Check size={18} aria-hidden="true" />
                  {line}
                </li>
              ))}
          </ul>
          {listing.exclusions && (
            <>
              <h2>Not included</h2>
              <ul>
                {listing.exclusions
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
        </section>
        <aside className="market-card market-booking-summary">
          <p className="market-provider">{listing.provider}</p>
          <strong className="market-detail-price">
            {servicePrice.format(listing.price_cents / 100)}
          </strong>
          <p>
            {listing.duration_minutes} min · Free cancellation until{' '}
            {listing.cancellation_hours} hours before
          </p>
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
                <li key={start}>{appointmentTime(start, preview.timezone)}</li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </main>
  )
}
