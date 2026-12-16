import { useQueries } from '@tanstack/react-query'
import { itemsQuery } from '@/lib/catalog'
import { cents } from '@/lib/money'
import { createFileRoute, Link } from '@tanstack/react-router'
import { AddToCart } from '@/components/AddToCart'
import { ProductCard } from '@/components/ProductCard'
import { toggleSaved, useSaved } from '@/lib/saved'

export const Route = createFileRoute('/wishlist')({
  ssr: false,
  component: Wishlist,
})

function Wishlist() {
  const items = useSaved('wishlist')
  const idGroups = Array.from(
    { length: Math.ceil(items.length / 8) },
    (_, index) =>
      items
        .slice(index * 8, index * 8 + 8)
        .map((item) => item.id)
        .join(','),
  )
  const results = useQueries({
    queries: idGroups.map((ids) => itemsQuery({ ids })),
  })
  const latest = new Map(
    results
      .flatMap((result) => result.data?.results ?? [])
      .map((item) => [item.id, item]),
  )
  return (
    <main className="content collection">
      <h1>Wishlist</h1>
      {items.length === 0 && (
        <p>
          Your wishlist is empty.{' '}
          <Link to="/search" search={{}}>
            Shop all products
          </Link>
        </p>
      )}
      <div className="products">
        {items.map((saved) => {
          const item = latest.get(saved.id) ?? saved
          const priceDropped = cents(item.price) < cents(saved.price)
          return (
            <div key={item.id}>
              <ProductCard item={item} />
              {priceDropped && (
                <span className="muted">Price dropped since you saved it</span>
              )}
              <AddToCart product={item} />
              <button
                type="button"
                onClick={() => toggleSaved('wishlist', item)}
              >
                Remove
              </button>
            </div>
          )
        })}
      </div>
    </main>
  )
}
