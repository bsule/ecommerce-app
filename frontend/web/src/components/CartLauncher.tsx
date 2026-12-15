import { ShoppingBag } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'

const Drawer = lazy(() =>
  import('./CartDrawer').then((module) => ({ default: module.CartDrawer })),
)

export function CartLauncher() {
  const [requested, setRequested] = useState(false)
  useEffect(() => {
    const show = () => setRequested(true)
    window.addEventListener('ecom-cart-open', show)
    return () => window.removeEventListener('ecom-cart-open', show)
  }, [])
  if (requested)
    return (
      <Suspense
        fallback={
          <button type="button" disabled aria-label="Loading cart">
            <ShoppingBag size={22} />
          </button>
        }
      >
        <Drawer initiallyOpen />
      </Suspense>
    )
  return (
    <button
      className="cart-trigger"
      type="button"
      aria-label="Open cart"
      onClick={() => setRequested(true)}
    >
      <ShoppingBag size={22} />
    </button>
  )
}
