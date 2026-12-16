import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ClientOnly, Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import type { CartLine } from '@/lib/cart'

export function AddToCart({
  product,
  label,
}: {
  product: CartLine['item']
  label?: string
}) {
  const client = useQueryClient()
  const available = product.in_stock
  const add = useMutation({
    mutationFn: async () => {
      const { addCartProduct } = await import('@/lib/cart')
      await addCartProduct(client, product)
    },
    onSuccess: () => {
      if (!document.querySelector('.quick-dialog[open]'))
        window.dispatchEvent(new Event('ecom-cart-open'))
    },
  })
  return (
    <ClientOnly
      fallback={
        <button className="button" disabled>
          Add to cart
        </button>
      }
    >
      <div aria-live="polite">
        <Button
          type="button"
          variant="primary"
          aria-label={label}
          disabled={!available}
          loading={add.isPending}
          onClick={() => add.mutate()}
        >
          {add.isPending
            ? 'Adding…'
            : available
              ? 'Add to cart'
              : 'Out of stock'}
        </Button>
        {add.isSuccess && (
          <p>
            Added to cart. <Link to="/cart">View cart</Link>
          </p>
        )}
        {add.error && <p role="alert">{add.error.message}</p>}
      </div>
    </ClientOnly>
  )
}
