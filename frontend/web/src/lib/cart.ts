import { cartQuery } from '@/lib/cart-query'
import { queryCollectionOptions } from '@tanstack/query-db-collection'
import { createCollection, useLiveQuery } from '@tanstack/react-db'
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import type { components } from '@/lib/api/schema.gen'
import { addLine, getCart, setLine } from '@/lib/commerce'
import { cents, decimal } from '@/lib/money'

type Cart = components['schemas']['Cart']
export type CartLine = Cart['lines'][number]

export function withQuantity(line: CartLine, quantity: number): CartLine {
  return {
    ...line,
    quantity,
    line_total: decimal(cents(line.item.price) * BigInt(quantity)),
  }
}

export function summarizeCart(lines: CartLine[]) {
  return {
    item_count: lines.reduce((total, line) => total + line.quantity, 0),
    subtotal: decimal(
      lines.reduce((total, line) => total + cents(line.line_total), 0n),
    ),
  }
}

function createCartCollection(client: QueryClient) {
  let writes: Promise<unknown> = Promise.resolve()

  function persist(item_id: number, quantity: number, append = false) {
    const task = writes.then(async () => {
      const write = append ? addLine : setLine
      const result = await write({ data: { item_id, quantity } })
      if (!result.cart) throw new Error(result.error)
      client.setQueryData(cartQuery.queryKey, result.cart)
    })
    writes = task.catch(() => undefined)
    return task
  }

  return createCollection(
    queryCollectionOptions<
      CartLine,
      () => Promise<Cart>,
      Error,
      typeof cartQuery.queryKey,
      number
    >({
      queryKey: cartQuery.queryKey,
      staleTime: 15_000,
      queryFn: () => getCart(),
      queryClient: client,
      select: (cart: Cart) => cart.lines,
      getKey: (line: CartLine) => line.item.id,
      onInsert: async ({ transaction, collection }) => {
        for (const mutation of transaction.mutations) {
          await persist(
            mutation.modified.item.id,
            mutation.modified.quantity,
            true,
          )
        }
        await collection.utils.refetch()
      },
      onUpdate: async ({ transaction, collection }) => {
        for (const mutation of transaction.mutations) {
          const metadata = mutation.metadata
          const add =
            metadata &&
            typeof metadata === 'object' &&
            'add' in metadata &&
            typeof metadata.add === 'number'
              ? metadata.add
              : undefined
          await persist(
            mutation.modified.item.id,
            add ?? mutation.modified.quantity,
            add !== undefined,
          )
        }
        await collection.utils.refetch()
      },
      onDelete: async ({ transaction, collection }) => {
        for (const mutation of transaction.mutations) {
          await persist(mutation.original.item.id, 0)
        }
        await collection.utils.refetch()
      },
    }),
  )
}

const collections = new WeakMap<
  QueryClient,
  ReturnType<typeof createCartCollection>
>()

function getCollection(client: QueryClient) {
  const existing = collections.get(client)
  if (existing) return existing
  const collection = createCartCollection(client)
  collections.set(client, collection)
  return collection
}

export function useCart() {
  const client = useQueryClient()
  const source = useQuery(cartQuery)
  const collection =
    typeof window === 'undefined' ? undefined : getCollection(client)
  const live = useLiveQuery(() => collection)
  const lines = live.isReady ? [...(live.data ?? [])] : source.data?.lines
  return {
    lines,
    ...summarizeCart(lines ?? []),
    isPending: source.isPending,
    error: source.error,
  }
}

export async function updateCartLine(
  client: QueryClient,
  id: number,
  quantity: number,
) {
  const collection = getCollection(client)
  await collection.preload()
  const line = collection.get(id)
  if (!line) {
    if (quantity === 0) return
    throw new Error('This item is no longer in your cart.')
  }
  if (line.quantity === quantity) return
  const transaction =
    quantity === 0
      ? collection.delete(id)
      : collection.update(id, (draft) =>
          Object.assign(draft, withQuantity(draft, quantity)),
        )
  await transaction.when('settled')
}

export async function addCartProduct(
  client: QueryClient,
  product: CartLine['item'],
  quantity = 1,
) {
  const collection = getCollection(client)
  await collection.preload()
  const line = collection.get(product.id)
  const transaction = line
    ? collection.update(
        product.id,
        { metadata: { add: quantity } },
        (draft) => {
          Object.assign(draft, withQuantity(draft, draft.quantity + quantity))
        },
      )
    : collection.insert({
        item: product,
        quantity,
        line_total: decimal(cents(product.price) * BigInt(quantity)),
      })
  await transaction.when('settled')
}
