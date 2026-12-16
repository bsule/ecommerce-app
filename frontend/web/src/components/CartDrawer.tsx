import { Link } from '@tanstack/react-router'
import { ShoppingBag } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useCart } from '@/lib/cart'
import { Price } from './ProductCard'

export function CartDrawer({
  initiallyOpen = false,
}: {
  initiallyOpen?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const cart = useCart()
  useEffect(() => {
    function show() {
      if (!dialog.current?.open) dialog.current?.showModal()
    }
    if (initiallyOpen) show()
    window.addEventListener('ecom-cart-open', show)
    return () => window.removeEventListener('ecom-cart-open', show)
  }, [initiallyOpen])
  return (
    <>
      <button
        type="button"
        className="cart-trigger"
        ref={trigger}
        aria-label="Open cart"
        onClick={() => {
          dialog.current?.showModal()
        }}
      >
        <ShoppingBag size={22} />
        <span className="cart-count" aria-label={`${cart.item_count} items`}>
          {cart.item_count || ''}
        </span>
      </button>
      <dialog
        className="cart-drawer"
        ref={dialog}
        aria-labelledby="cart-drawer-title"
        onClose={() => trigger.current?.focus({ preventScroll: true })}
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
          {!cart.isPending && !cart.error && cart.item_count === 0 && (
            <p>Your cart is empty.</p>
          )}
          {!!cart.item_count && (
            <>
              <ul>
                {cart.lines?.map(({ item, quantity, line_total }) => (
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
              <Price price={cart.subtotal} />
            </>
          )}
          <Link
            className="button"
            to="/cart"
            onClick={() => dialog.current?.close()}
          >
            View cart
          </Link>
          {!!cart.item_count && (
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
