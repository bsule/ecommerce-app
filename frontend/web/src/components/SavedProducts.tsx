import { ClientOnly } from '@tanstack/react-router'
import { Heart } from 'lucide-react'
import { lazy, Suspense, useState, useSyncExternalStore } from 'react'
import type { components } from '@/lib/api/schema.gen'
import { readViewedQueue } from '@/lib/viewed-queue'

type Product = components['schemas']['ItemSummary']
const loadComponents = () => import('./SavedProductsLive')
const SaveLive = lazy(() =>
  loadComponents().then((module) => ({ default: module.SaveControls })),
)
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

const blankControls = <div className="save-controls" aria-hidden="true" />

export function SaveControls({ item }: { item: Product }) {
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const active = useSyncExternalStore(
    subscribe,
    () => hasSaved('wishlist') || hasSaved('compare'),
    server,
  )
  async function activate(name: 'wishlist' | 'compare') {
    setBusy(true)
    try {
      const saved = await import('@/lib/saved')
      await saved.toggleSaved(name, item)
      setLoaded(true)
      window.dispatchEvent(new Event('ecom-saved-change'))
    } finally {
      setBusy(false)
    }
  }
  if (active || loaded)
    return (
      <Suspense fallback={blankControls}>
        <SaveLive item={item} />
      </Suspense>
    )
  return (
    <ClientOnly fallback={blankControls}>
      <div className="save-controls">
        <button
          type="button"
          aria-label={`Save ${item.name}`}
          aria-pressed={false}
          disabled={busy}
          onClick={() => void activate('wishlist')}
        >
          <Heart size={18} />
        </button>
        <label>
          <input
            type="checkbox"
            checked={false}
            disabled={busy}
            onChange={() => void activate('compare')}
          />{' '}
          Compare
        </label>
      </div>
    </ClientOnly>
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
