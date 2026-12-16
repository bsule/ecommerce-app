import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useRouterState } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpRight,
  Bike,
  Clock3,
  MapPin,
  Search,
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
            <MapPin size={16} /> San Francisco pilot
          </p>
          <h1>
            Good work.
            <br />
            Close to home.
          </h1>
          <p>
            Find a nearby bike workshop for anything from a quick wash to a full
            detail.
          </p>
          <form
            className="market-search"
            key={JSON.stringify(search)}
            onSubmit={(event) => {
              event.preventDefault()
              const fields = new FormData(event.currentTarget)
              const price = String(fields.get('max_price') ?? '')
              void navigate({
                search: {
                  q: String(fields.get('q')).trim() || undefined,
                  date: String(fields.get('date')) || undefined,
                  zip: String(fields.get('zip')) || undefined,
                  category: search.category,
                  mode: search.mode,
                  max_price: price ? Number(price) * 100 : undefined,
                },
                hash: 'listings',
              })
            }}
          >
            <label>
              Service
              <input
                name="q"
                placeholder="Bike cleaning"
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
            <label className="market-search-date">
              Date (optional)
              <input type="date" name="date" defaultValue={search.date} />
            </label>
            <label className="market-search-date market-search-price">
              Max price (USD)
              <input
                type="number"
                name="max_price"
                min="0"
                step="1"
                inputMode="numeric"
                defaultValue={
                  search.max_price !== undefined
                    ? search.max_price / 100
                    : undefined
                }
              />
            </label>
            <button type="submit" className="market-button">
              <Search size={18} /> Find services
            </button>
          </form>
        </div>
        <div className="market-photo" aria-hidden="true">
          <img src="/marketplace-workshop.webp" alt="" fetchPriority="high" />
        </div>
      </section>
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
                    <Clock3 size={15} /> {item.duration_minutes} min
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
              Browse all services <ArrowRight size={16} />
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
  return (
    <div
      className="market-actions market-filters"
      role="group"
      aria-label="Filters"
    >
      <label>
        Category
        <select
          value={search.category ?? ''}
          onChange={(event) =>
            update({ category: event.target.value || undefined })
          }
        >
          <option value="">All categories</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
      </label>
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
    </div>
  )
}
