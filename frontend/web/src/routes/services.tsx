import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { ArrowUpRight, MapPin } from 'lucide-react'
import styles from '@/styles/services.css?url'

export const Route = createFileRoute('/services')({
  head: () => ({
    links: [{ rel: 'stylesheet', href: styles }],
  }),
  component: ServicesLayout,
})

function ServicesLayout() {
  return (
    <div className="market">
      <header className="market-header">
        <Link to="/services" className="market-logo">
          <MapPin size={23} aria-hidden="true" /> Localstead
        </Link>
        <nav aria-label="Marketplace">
          <Link to="/services/appointments">My appointments</Link>
          <Link to="/services/workspace">Provider workspace</Link>
          <Link to="/services" hash="listings">
            Browse services
          </Link>
          <Link to="/" search={{ shop: true }} className="market-shop">
            Electronics shop <ArrowUpRight size={15} />
          </Link>
        </nav>
      </header>
      <Outlet />
      <footer className="market-footer">
        Localstead · San Francisco service pilot
      </footer>
    </div>
  )
}
