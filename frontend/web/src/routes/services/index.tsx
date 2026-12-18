import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useRouterState } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpRight,
  Bike,
  CalendarCheck2,
  Clock3,
  MapPin,
  Search,
  Sparkles,
} from 'lucide-react'
import { appointmentTime } from '@/lib/appointments'
import {
  discoverySearch,
  servicePrice,
  servicesQuery,
  type DiscoverySearch,
} from '@/lib/services'

const emptyStates = {
  no_coverage: {
    title: 'No providers serve this ZIP yet',
    body: 'The pilot covers parts of San Francisco. Try a nearby ZIP code.',
  },
  no_match: {
    title: 'No services match these filters',
    body: 'Try a broader search, a higher price limit or another category.',
  },
  no_availability: {
    title: 'No open times on this date',
    body: 'These services are booked or closed that day. Try another date.',
  },
} as const

export const Route = createFileRoute('/services/')({
  validateSearch: discoverySearch,
  loaderDeps: ({ search }) => discoverySearch.parse(search),
  loader: ({ context, deps }) =>
    context.queryClient.ensureQueryData(servicesQuery(deps)),
  head: () => ({ meta: [{ title: 'Localstead | Find local services' }] }),
  component: Discovery,
})

function Discovery() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data } = useSuspenseQuery(servicesQuery(search))
  const pending = useRouterState({ select: (state) => state.isLoading })

  return (
    <main className="market-main">
      <section className="market-hero">
        <div className="market-intro">
          <p className="market-location">
            <MapPin size={16} aria-hidden="true" /> San Francisco pilot
          </p>
          <h1>
            Good work.
            <br />
            <span>Close to home.</span>
          </h1>
          <p>
            Pick a nearby workshop service at a clear price, or ask local shops
            for a custom quote.
          </p>
          <form
            className="market-search"
            key={`${search.q ?? ''}|${search.zip ?? ''}`}
            onSubmit={(event) => {
              event.preventDefault()
              const fields = new FormData(event.currentTarget)
              void navigate({
                search: {
                  ...search,
                  q: String(fields.get('q')).trim() || undefined,
                  zip: String(fields.get('zip')).trim() || undefined,
                  page: undefined,
                },
                hash: 'listings',
              })
            }}
          >
            <label>
              Service
              <input
                name="q"
                placeholder="Bike cleaning or tune-up"
                maxLength={100}
                defaultValue={search.q}
              />
            </label>
            <label>
              ZIP code
              <input
                name="zip"
                placeholder="94110"
                inputMode="numeric"
                autoComplete="postal-code"
                pattern="[0-9]{5}"
                maxLength={5}
                defaultValue={search.zip}
              />
            </label>
            <button type="submit" className="market-button">
              <Search size={18} aria-hidden="true" /> Find services
            </button>
          </form>
          <p className="market-hero-note">
            Need an in-home visit or custom job?{' '}
            <Link to="/services/jobs">Request a quote</Link>
          </p>
        </div>
        <div className="market-photo" aria-hidden="true">
          <img src="/marketplace-workshop.webp" alt="" fetchPriority="high" />
        </div>
      </section>

      <ol className="market-how" aria-label="How Localstead works">
        <li>
          <span className="market-how-icon" aria-hidden="true">
            <Sparkles size={16} />
          </span>
          <div>
            <strong>Pick a service or quote</strong>
            <span>Book a fixed-price drop-off or request custom quotes.</span>
          </div>
        </li>
        <li>
          <span className="market-how-icon" aria-hidden="true">
            <Clock3 size={16} />
          </span>
          <div>
            <strong>Choose a day &amp; time</strong>
            <span>Reserve an open slot without paying upfront.</span>
          </div>
        </li>
        <li>
          <span className="market-how-icon" aria-hidden="true">
            <CalendarCheck2 size={16} />
          </span>
          <div>
            <strong>Workshop confirms</strong>
            <span>Get confirmation within 24 hours and drop your bike off.</span>
          </div>
        </li>
      </ol>

      <section id="listings" className="market-listings" aria-busy={pending}>
        <div className="market-section-title">
          <h2>
            {search.zip ? `Services near ${search.zip}` : 'Bike care near you'}
          </h2>
          <p role="status">
            {pending
              ? 'Updating results…'
              : `${data.count} ${data.count === 1 ? 'service' : 'services'} · Demo listings`}
          </p>
        </div>
        <Filters search={search} categories={data.categories} />
        {data.results.length ? (
          <div className="market-grid">
            {data.results.map((item) => (
              <Link
                className="market-card"
                key={item.slug}
                to="/services/$slug"
                params={{ slug: item.slug }}
              >
                <div className="market-card-top">
                  <span>
                    <Bike size={22} aria-hidden="true" />
                  </span>
                  <ArrowUpRight size={20} aria-hidden="true" />
                </div>
                <p className="market-provider">
                  {item.provider} · {item.neighborhood}
                </p>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
                <p className="market-card-detail">
                  {item.offers_in_home
                    ? 'Drop-off or in-home quote'
                    : 'Drop-off'}
                  {item.rating_count > 0 &&
                    ` · ★ ${item.rating_average?.toFixed(1)} (${item.rating_count})`}
                </p>
                <p className="market-card-detail">
                  {item.earliest_start
                    ? `Next opening ${appointmentTime(item.earliest_start, item.timezone)}`
                    : 'No openings in the next two weeks'}
                </p>
                <div className="market-card-meta">
                  <strong>{servicePrice.format(item.price_cents / 100)}</strong>
                  <span>
                    <Clock3 size={15} aria-hidden="true" />{' '}
                    {item.duration_minutes} min
                  </span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="market-empty">
            <h3>
              {data.status === 'ok'
                ? 'No services found'
                : emptyStates[data.status].title}
            </h3>
            <p>
              {data.status === 'ok'
                ? 'Try another search.'
                : emptyStates[data.status].body}
            </p>
            <Link to="/services" hash="listings">
              Browse all services <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        )}
        {data.pages > 1 && (
          <nav className="market-actions" aria-label="Result pages">
            {data.page > 1 && (
              <Link
                to="/services"
                search={{ ...search, page: data.page - 1 }}
                hash="listings"
              >
                Previous page
              </Link>
            )}
            <span>
              Page {data.page} of {data.pages}
            </span>
            {data.page < data.pages && (
              <Link
                to="/services"
                search={{ ...search, page: data.page + 1 }}
                hash="listings"
              >
                Next page
              </Link>
            )}
          </nav>
        )}
      </section>
    </main>
  )
}

function Filters({
  search,
  categories,
}: {
  search: DiscoverySearch
  categories: string[]
}) {
  const navigate = Route.useNavigate()
  const update = (changes: Partial<DiscoverySearch>) =>
    void navigate({
      search: { ...search, ...changes, page: undefined },
      hash: 'listings',
    })
  const hasFilters = Boolean(
    search.q ||
      search.zip ||
      search.category ||
      search.mode ||
      search.date ||
      search.max_price !== undefined,
  )
  return (
    <div className="market-filter-bar">
      {categories.length > 0 && (
        <div
          className="market-pills"
          role="group"
          aria-label="Categories"
        >
          <button
            type="button"
            className="market-pill"
            aria-pressed={!search.category}
            onClick={() => update({ category: undefined })}
          >
            All
          </button>
          {categories.map((category) => (
            <button
              key={category}
              type="button"
              className="market-pill"
              aria-pressed={search.category === category}
              onClick={() =>
                update({
                  category: search.category === category ? undefined : category,
                })
              }
            >
              {category}
            </button>
          ))}
        </div>
      )}
      <div
        className="market-actions market-filters"
        role="group"
        aria-label="Filters"
      >
        <label>
          Service type
          <select
            value={search.mode ?? ''}
            onChange={(event) =>
              update({
                mode:
                  event.target.value === 'drop_off' ||
                  event.target.value === 'in_home'
                    ? event.target.value
                    : undefined,
              })
            }
          >
            <option value="">Any</option>
            <option value="drop_off">Drop-off</option>
            <option value="in_home">In-home quotes</option>
          </select>
        </label>
        <label>
          Date
          <input
            type="date"
            value={search.date ?? ''}
            onChange={(event) =>
              update({ date: event.target.value || undefined })
            }
          />
        </label>
        <label className="market-filter-price">
          Max price (USD)
          <input
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            placeholder="Any"
            value={
              search.max_price !== undefined ? search.max_price / 100 : ''
            }
            onChange={(event) => {
              const raw = event.target.value.trim()
              update({
                max_price:
                  raw && Number.isFinite(Number(raw))
                    ? Math.max(0, Math.round(Number(raw) * 100))
                    : undefined,
              })
            }}
          />
        </label>
        {hasFilters && (
          <Link to="/services" hash="listings" className="market-clear-link">
            Clear filters
          </Link>
        )}
      </div>
    </div>
  )
}
