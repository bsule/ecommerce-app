import { useEffect } from 'react'
import { ClientOnly, Link } from '@tanstack/react-router'
import { Heart } from 'lucide-react'
import { ProductCard } from './ProductCard'
import { flushViewedQueue, toggleSaved, useSaved } from '@/lib/saved'
import type { components } from '@/lib/api/schema.gen'

type Product = components['schemas']['ItemSummary']

export function SaveControls({ item }: { item: Product }) {
  const wishlist = useSaved('wishlist')
  const compare = useSaved('compare')
  const wanted = wishlist.some((product) => product.id === item.id)
  const comparing = compare.some((product) => product.id === item.id)
  return (
    <ClientOnly fallback={<div className="save-controls" aria-hidden="true" />}>
      <div className="save-controls">
        <button
          type="button"
          aria-label={`Save ${item.name}`}
          aria-pressed={wanted}
          onClick={() => toggleSaved('wishlist', item)}
        >
          <Heart size={18} fill={wanted ? 'currentColor' : 'none'} />
        </button>
        <label>
          <input
            type="checkbox"
            checked={comparing}
            disabled={!comparing && compare.length >= 4}
            onChange={() => toggleSaved('compare', item)}
          />{' '}
          Compare
        </label>
      </div>
    </ClientOnly>
  )
}

export function CompareTray() {
  const products = useSaved('compare')
  if (!products.length) return null
  return (
    <aside className="compare-tray" aria-label="Compare selection">
      {products.map((item) => (
        <button
          type="button"
          key={item.id}
          aria-label={`Remove ${item.name} from comparison`}
          onClick={() => toggleSaved('compare', item)}
        >
          {item.name} ×
        </button>
      ))}
      <Link
        className="button"
        to="/compare"
        search={{ ids: products.map((item) => item.id) }}
      >
        Compare ({products.length})
      </Link>
    </aside>
  )
}

export function RecentlyViewed({ exclude }: { exclude?: number }) {
  const items = useSaved('recent').filter((item) => item.id !== exclude)
  useEffect(() => {
    void flushViewedQueue()
    const sync = () => {
      void flushViewedQueue()
    }
    window.addEventListener('ecom-saved-change', sync)
    return () => window.removeEventListener('ecom-saved-change', sync)
  }, [])
  if (!items.length) return null
  return (
    <section className="collection">
      <h2>Recently viewed</h2>
      <div className="products">
        {items.map((item) => (
          <ProductCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  )
}
