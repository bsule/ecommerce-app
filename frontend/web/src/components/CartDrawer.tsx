import { queryOptions, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ShoppingBag } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getCart } from '@/lib/commerce'
import { Price } from './ProductCard'

export const cartQuery = queryOptions({
  queryKey: ['cart'],
  queryFn: () => getCart(),
})

export function CartDrawer() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const cart = useQuery({ ...cartQuery, enabled: open })
  useEffect(() => {
    function show() {
      if (!dialog.current?.open) dialog.current?.showModal()
      setOpen(true)
    }
    window.addEventListener('ecom-cart-open', show)
    return () => window.removeEventListener('ecom-cart-open', show)
  }, [])
  return (
    <>
      <button
        type="button"
        className="cart-trigger"
        aria-label="Open cart"
        onClick={() => {
          dialog.current?.showModal()
          setOpen(true)
        }}
      >
        <ShoppingBag size={22} />
        <span
          className="cart-count"
          aria-label={`${cart.data?.item_count ?? 0} items`}
        >
          {cart.data?.item_count || ''}
        </span>
      </button>
      <dialog
        className="cart-drawer"
        ref={dialog}
        aria-labelledby="cart-drawer-title"
        onClose={() => setOpen(false)}
      >
        <div className="dialog-inner">
          <button
            type="button"
            className="dialog-close"
            aria-label="Close cart"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
          <h2 id="cart-drawer-title">Your cart</h2>
          {cart.isPending && <p role="status">Loading cart…</p>}
          {cart.error && <p role="alert">Unable to load your cart.</p>}
          {cart.data?.item_count === 0 && <p>Your cart is empty.</p>}
          {!!cart.data?.item_count && (
            <>
              <ul>
                {cart.data.lines.map(({ item, quantity, line_total }) => (
                  <li className="cart-line" key={item.id}>
                    <div>
                      <strong>{item.name}</strong>
                      <p>Quantity {quantity}</p>
                    </div>
                    <Price price={line_total} />
                  </li>
                ))}
              </ul>
              <h3>Subtotal</h3>
              <Price price={cart.data.subtotal} />
            </>
          )}
          <Link
            className="button"
            to="/cart"
            onClick={() => dialog.current?.close()}
          >
            View cart
          </Link>
          {!!cart.data?.item_count && (
            <Link
              className="button"
              to="/checkout"
              onClick={() => dialog.current?.close()}
            >
              Checkout
            </Link>
          )}
        </div>
      </dialog>
    </>
  )
}
