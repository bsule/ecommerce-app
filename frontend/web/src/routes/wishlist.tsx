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
        {items.map((item) => (
          <div key={item.id}>
            <ProductCard item={item} />
            <AddToCart id={item.id} available={item.in_stock} />
            <button type="button" onClick={() => toggleSaved('wishlist', item)}>
              Remove
            </button>
          </div>
        ))}
      </div>
    </main>
  )
}
