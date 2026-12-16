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
import { discoverySearch, servicePrice, servicesQuery } from '@/lib/services'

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
              void navigate({
                search: {
                  q: String(fields.get('q')).trim() || undefined,
                  date: String(fields.get('date')) || undefined,
                  zip: String(fields.get('zip')) || undefined,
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
              : `${data.length} ${data.length === 1 ? 'service' : 'services'} · Demo listings`}
          </p>
        </div>
        {data.length ? (
          <div className="market-grid">
            {data.map((item) => (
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
            <h3>No services match this search</h3>
            <p>Try another search or browse the pilot listings.</p>
            <Link to="/services" hash="listings">
              Browse all services <ArrowRight size={16} />
            </Link>
          </div>
        )}
      </section>
    </main>
  )
}
