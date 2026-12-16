import { Link } from '@tanstack/react-router'
import type { components } from '@/lib/api/schema.gen'

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
})

export function Price({
  price,
  original,
}: {
  price: string
  original?: string | null
}) {
  return (
    <p className="price">
      {currency.format(Number(price))}
      {original && <del>{currency.format(Number(original))}</del>}
    </p>
  )
}

export function ProductCard({
  item,
  eagerImage = false,
}: {
  item: components['schemas']['ItemSummary']
  eagerImage?: boolean
}) {
  if (!item.slug) return null
  return (
    <Link
      className="product"
      to="/products/$slug"
      params={{ slug: item.slug }}
      viewTransition
    >
      <div
        className="product-image"
        style={
          {
            '--product-transition': `product-${item.id}`,
          } as React.CSSProperties
        }
      >
        {item.image && (
          <img
            src={item.image}
            alt=""
            width={384}
            height={288}
            loading={eagerImage ? 'eager' : 'lazy'}
            decoding={eagerImage ? undefined : 'async'}
          />
        )}
        {item.on_sale && (
          <span className="sale">{item.discount_percent}% off</span>
        )}
      </div>
      <div className="product-content">
        <p className="muted">{item.brand?.name}</p>
        <h3>{item.name}</h3>
        <Price price={item.price} original={item.compare_at_price} />
      </div>
    </Link>
  )
}
