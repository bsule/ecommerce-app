import { cartQuery } from '@/lib/cart-query'
import { useDebouncer } from '@tanstack/react-pacer'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { Price } from '@/components/ProductCard'
import {
  addCartProduct,
  type CartLine,
  summarizeCart,
  updateCartLine,
  useCart,
  withQuantity,
} from '@/lib/cart'

export const Route = createFileRoute('/cart')({
  ssr: 'data-only',
  loader: ({ context }) => context.queryClient.ensureQueryData(cartQuery),
  component: Cart,
})

function Cart() {
  const cart = useCart()
  const client = useQueryClient()
  const [draft, setDraft] = useState<{
    id: number
    quantity: number
    removed?: CartLine
  }>()
  const [removed, setRemoved] = useState<CartLine>()
  const pending = useRef<typeof draft>(undefined)
  const update = useMutation({
    mutationFn: ({ id, quantity }: NonNullable<typeof draft>) =>
      updateCartLine(client, id, quantity),
    onSuccess: (_result, change) => {
      if (change.removed) setRemoved(change.removed)
    },
    onSettled: () => {
      pending.current = undefined
      setDraft(undefined)
    },
  })
  const restore = useMutation({
    mutationFn: (line: CartLine) =>
      addCartProduct(client, line.item, line.quantity),
    onSuccess: () => setRemoved(undefined),
  })
  const debouncer = useDebouncer(
    (change: NonNullable<typeof draft>) => {
      if (pending.current !== change) return
      update.mutate(change)
    },
    { wait: 350, onUnmount: (instance) => instance.flush() },
  )
  function setQuantity(id: number, quantity: number) {
    const change = {
      id,
      quantity,
      removed:
        quantity === 0
          ? cart.lines?.find((line) => line.item.id === id)
          : undefined,
    }
    pending.current = change
    setDraft(change)
    debouncer.maybeExecute(change)
  }

  const lines = (cart.lines ?? []).flatMap((line) => {
    if (draft?.id !== line.item.id) return [line]
    return draft.quantity > 0 ? [withQuantity(line, draft.quantity)] : []
  })
  const totals = summarizeCart(lines)
  const busy = draft !== undefined || update.isPending || restore.isPending

  return (
    <main className="content collection">
      <h1>Your cart</h1>
      {cart.isPending && <p role="status">Loading cart…</p>}
      {cart.error && <p role="alert">Unable to load your cart.</p>}
      {!cart.isPending && !cart.error && lines.length === 0 && (
        <p>
          Your cart is empty.{' '}
          <Link to="/search" search={{}}>
            Explore products
          </Link>
        </p>
      )}
      {lines.map(({ item, quantity, line_total }) => (
        <section className="cart-line" key={item.id}>
          {item.image && <img src={item.image} alt="" width={72} height={72} />}
          <div>
            <h2>
              {item.slug ? (
                <Link to="/products/$slug" params={{ slug: item.slug }}>
                  {item.name}
                </Link>
              ) : (
                item.name
              )}
            </h2>
            <Price price={line_total} />
          </div>
          <div className="stepper" aria-label={`Quantity for ${item.name}`}>
            <button
              type="button"
              aria-label={`Decrease quantity for ${item.name}`}
              disabled={
                update.isPending ||
                restore.isPending ||
                (draft !== undefined && draft.id !== item.id)
              }
              onClick={() => setQuantity(item.id, quantity - 1)}
            >
              −
            </button>
            <span>{quantity}</span>
            <button
              type="button"
              aria-label={`Increase quantity for ${item.name}`}
              disabled={
                update.isPending ||
                restore.isPending ||
                (draft !== undefined && draft.id !== item.id) ||
                quantity >= item.stock
              }
              onClick={() => setQuantity(item.id, quantity + 1)}
            >
              +
            </button>
          </div>
          <button
            type="button"
            disabled={
              update.isPending ||
              restore.isPending ||
              (draft !== undefined && draft.id !== item.id)
            }
            onClick={() => setQuantity(item.id, 0)}
          >
            Remove
          </button>
        </section>
      ))}
      {removed && (
        <div className="category-nav">
          <p role="status">{removed.item.name} removed.</p>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => restore.mutate(removed)}
          >
            Undo
          </button>
        </div>
      )}
      {(update.error || restore.error) && (
        <p role="alert">{(update.error ?? restore.error)?.message}</p>
      )}
      {totals.item_count > 0 && (
        <section className="collection">
          <h2>Subtotal</h2>
          <Price price={totals.subtotal} />
          {busy ? (
            <button className="button" disabled>
              Updating cart…
            </button>
          ) : (
            <Link className="button" to="/checkout">
              Checkout
            </Link>
          )}
        </section>
      )}
    </main>
  )
}
