import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { MapPin } from 'lucide-react'
import { MarketplaceError } from '@/components/MarketplaceError'
import styles from '@/styles/services.css?url'

export const Route = createFileRoute('/services')({
  head: () => ({
    links: [{ rel: 'stylesheet', href: styles }],
  }),
  component: ServicesLayout,
  errorComponent: () => (
    <div className="market">
      <MarketplaceError />
    </div>
  ),
})

function ServicesLayout() {
  return (
    <div className="market">
      <header className="market-header">
        <Link to="/services" className="market-logo">
          <MapPin size={23} aria-hidden="true" /> Localstead
        </Link>
        <nav aria-label="Marketplace">
          <Link to="/services/jobs">Jobs and quotes</Link>
          <Link to="/services/appointments">My appointments</Link>
          <Link to="/services/workspace">Provider workspace</Link>
          <Link to="/services" hash="listings">
            Browse services
          </Link>
        </nav>
      </header>
      <Outlet />
      <footer className="market-footer">
        Localstead · San Francisco service pilot ·{' '}
        <Link to="/services/apply">Offer a service</Link> ·{' '}
        <Link to="/services/staff">Staff</Link>
      </footer>
    </div>
  )
}
