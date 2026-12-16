import { toggleSaved, useSaved } from '@/lib/saved'
import { Heart } from 'lucide-react'
import { lazy, Suspense, useSyncExternalStore } from 'react'
import type { components } from '@/lib/api/schema.gen'
import { readViewedQueue } from '@/lib/viewed-queue'

type Product = components['schemas']['ItemSummary']
const loadComponents = () => import('./SavedProductsLive')
const CompareLive = lazy(() =>
  loadComponents().then((module) => ({ default: module.CompareTray })),
)
const RecentLive = lazy(() =>
  loadComponents().then((module) => ({ default: module.RecentlyViewed })),
)

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener)
  window.addEventListener('ecom-saved-change', listener)
  return () => {
    window.removeEventListener('storage', listener)
    window.removeEventListener('ecom-saved-change', listener)
  }
}
const server = () => false

function hasSaved(key: string) {
  try {
    const snapshot: unknown = JSON.parse(
      localStorage.getItem(`ecom.db.${key}`) ?? '{}',
    )
    return (
      snapshot !== null &&
      typeof snapshot === 'object' &&
      Object.keys(snapshot).length > 0
    )
  } catch {
    return false
  }
}

export function SaveControls({ item }: { item: Product }) {
  const wishlist = useSaved('wishlist')
  const compare = useSaved('compare')
  const wanted = wishlist.some((product) => product.id === item.id)
  const comparing = compare.some((product) => product.id === item.id)
  return (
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
  )
}

export function CompareTray() {
  const active = useSyncExternalStore(
    subscribe,
    () => hasSaved('compare'),
    server,
  )
  return active ? (
    <Suspense fallback={null}>
      <CompareLive />
    </Suspense>
  ) : null
}

export function RecentlyViewed({ exclude }: { exclude?: number }) {
  const active = useSyncExternalStore(
    subscribe,
    () =>
      readViewedQueue().some((product) => product.id !== exclude) ||
      hasSaved('recent'),
    server,
  )
  return active ? (
    <Suspense fallback={null}>
      <RecentLive exclude={exclude} />
    </Suspense>
  ) : null
}
