import { cartQuery } from '@/components/CartDrawer'
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Price } from '@/components/ProductCard'
import { setLine } from '@/lib/commerce'
import { cents, decimal } from '@/lib/money'
import type { components } from '@/lib/api/schema.gen'

export const Route = createFileRoute('/cart')({
  ssr: 'data-only',
  loader: ({ context }) => context.queryClient.ensureQueryData(cartQuery),
  component: Cart,
})

function Cart() {
  const { data } = useSuspenseQuery(cartQuery)
  const client = useQueryClient()
  const update = useMutation({
    mutationFn: async (variables: Parameters<typeof setLine>[0]) => {
      const result = await setLine(variables)
      if (!result.cart) throw new Error(result.error)
      return result.cart
    },
    onMutate: async ({ data: { item_id, quantity } }) => {
      await client.cancelQueries({ queryKey: cartQuery.queryKey })
      const previous = client.getQueryData(cartQuery.queryKey)
      client.setQueryData(
        cartQuery.queryKey,
        (cart: components['schemas']['Cart'] | undefined) => {
          if (!cart) return cart
          const lines = cart.lines.flatMap((line) => {
            if (line.item.id !== item_id) return [line]
            return quantity > 0
              ? [
                  {
                    ...line,
                    quantity,
                    line_total: decimal(
                      cents(line.item.price) * BigInt(quantity),
                    ),
                  },
                ]
              : []
          })
          return {
            ...cart,
            lines,
            item_count: lines.reduce((total, line) => total + line.quantity, 0),
            subtotal: decimal(
              lines.reduce((total, line) => total + cents(line.line_total), 0n),
            ),
          }
        },
      )
      return previous
    },
    onSuccess: (cart) => client.setQueryData(cartQuery.queryKey, cart),
    onError: (_error, _variables, previous) =>
      client.setQueryData(cartQuery.queryKey, previous),
  })

  return (
    <main className="content collection">
      <h1>Your cart</h1>
      {data.lines.length === 0 && (
        <p>
          Your cart is empty.{' '}
          <Link to="/search" search={{}}>
            Explore products
          </Link>
        </p>
      )}
      {data.lines.map(({ item, quantity, line_total }) => (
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
              disabled={update.isPending}
              onClick={() =>
                update.mutate({
                  data: { item_id: item.id, quantity: quantity - 1 },
                })
              }
            >
              −
            </button>
            <span>{quantity}</span>
            <button
              type="button"
              aria-label={`Increase quantity for ${item.name}`}
              disabled={update.isPending || quantity >= item.stock}
              onClick={() =>
                update.mutate({
                  data: { item_id: item.id, quantity: quantity + 1 },
                })
              }
            >
              +
            </button>
          </div>
          <button
            type="button"
            disabled={update.isPending}
            onClick={() =>
              update.mutate({ data: { item_id: item.id, quantity: 0 } })
            }
          >
            Remove
          </button>
        </section>
      ))}
      {update.error && <p role="alert">{update.error.message}</p>}
      {data.item_count > 0 && (
        <section className="collection">
          <h2>Subtotal</h2>
          <Price price={data.subtotal} />
          {update.isPending ? (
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
