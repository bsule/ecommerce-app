import { Link } from '@tanstack/react-router'
import { CircleAlert, RotateCw } from 'lucide-react'

export function MarketplaceError({
  title = 'This page couldn’t load',
}: {
  title?: string
}) {
  return (
    <main className="market-main market-error">
      <section className="market-card">
        <span className="market-error-icon">
          <CircleAlert size={24} aria-hidden="true" />
        </span>
        <h1>{title}</h1>
        <p>Try reloading the page in a moment.</p>
        <div className="market-actions">
          <button
            type="button"
            className="market-button"
            onClick={() => window.location.reload()}
          >
            <RotateCw size={16} aria-hidden="true" /> Try again
          </button>
          <Link to="/services">Browse services</Link>
        </div>
      </section>
    </main>
  )
}
