import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { MapPin } from 'lucide-react'
import { MarketplaceError } from '@/components/MarketplaceError'
import { MarketplaceHeader } from '@/components/MarketplaceHeader'
import { getSession } from '@/lib/commerce'
import styles from '@/styles/services.css?url'

export const Route = createFileRoute('/services')({
  // Who is signed in, for the account menu. Sign-in and sign-out invalidate the router.
  loader: async () => {
    try {
      return { viewer: await getSession() }
    } catch {
      return { viewer: null }
    }
  },
  head: () => ({
    links: [{ rel: 'stylesheet', href: styles }],
  }),
  staleTime: 60_000,
  component: ServicesLayout,
  errorComponent: () => (
    <div className="market market-palette">
      <MarketplaceError />
    </div>
  ),
})

function ServicesLayout() {
  const { viewer } = Route.useLoaderData()
  return (
    <div className="market market-palette">
      <MarketplaceHeader viewer={viewer} />
      <Outlet />
      <footer className="market-footer">
        <div className="market-footer-brand">
          <Link to="/services" className="market-logo">
            <span className="market-logo-mark" aria-hidden="true">
              <MapPin size={18} />
            </span>
            Localstead
          </Link>
          <p>
            Trusted local workshops, booked in minutes. San Francisco pilot.
          </p>
        </div>
        <nav aria-label="Customers">
          <h2>Customers</h2>
          <Link to="/services">Browse services</Link>
          <Link to="/services/jobs">Request a quote</Link>
          <Link to="/services/appointments">My appointments</Link>
        </nav>
        <nav aria-label="Providers">
          <h2>Providers</h2>
          <Link to="/services/apply">Offer a service</Link>
          <Link to="/services/workspace">Provider workspace</Link>
        </nav>
        <nav aria-label="Localstead">
          <h2>Localstead</h2>
          <Link to="/services/staff">Staff</Link>
          <Link to="/" search={{ shop: true }}>
            Electronics store
          </Link>
        </nav>
      </footer>
    </div>
  )
}
