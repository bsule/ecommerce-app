import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ClientOnly, Link } from '@tanstack/react-router'
import { addLine } from '@/lib/commerce'

export function AddToCart({
  id,
  available,
}: {
  id: number
  available: boolean
}) {
  const client = useQueryClient()
  const add = useMutation({
    mutationFn: () => addLine({ data: { item_id: id, quantity: 1 } }),
    onSuccess: (result) => {
      if (result.cart) {
        client.setQueryData(['cart'], result.cart)
        if (!document.querySelector('.quick-dialog[open]'))
          window.dispatchEvent(new Event('ecom-cart-open'))
      }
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
        <button
          type="button"
          className="button"
          disabled={!available || add.isPending}
          onClick={() => add.mutate()}
        >
          {add.isPending
            ? 'Adding…'
            : available
              ? 'Add to cart'
              : 'Out of stock'}
        </button>
        {add.data?.cart && (
          <p>
            Added to cart. <Link to="/cart">View cart</Link>
          </p>
        )}
        {(add.data?.error || add.error) && (
          <p role="alert">{add.data?.error ?? 'Unable to add the product.'}</p>
        )}
      </div>
    </ClientOnly>
  )
}
