import { useEffect, useRef, useState } from 'react'
import { AddToCart } from '@/components/AddToCart'
import { Price } from '@/components/ProductCard'
import type { components } from '@/lib/api/schema.gen'

export function ProductPurchase({
  item,
}: {
  item: components['schemas']['ItemDetail']
}) {
  const action = useRef<HTMLDivElement>(null)
  const [sticky, setSticky] = useState(false)
  useEffect(() => {
    if (!action.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      setSticky(
        Boolean(
          entry && !entry.isIntersecting && entry.boundingClientRect.bottom < 0,
        ),
      )
    })
    observer.observe(action.current)
    return () => observer.disconnect()
  }, [])

  return (
    <>
      <div ref={action}>
        <AddToCart product={item} />
      </div>
      {item.in_stock && sticky && (
        <aside className="sticky-purchase" aria-label="Quick purchase">
          <div>
            <strong>{item.name}</strong>
            <Price price={item.price} />
          </div>
          <AddToCart product={item} label={`Add ${item.name} to cart`} />
        </aside>
      )}
    </>
  )
}
