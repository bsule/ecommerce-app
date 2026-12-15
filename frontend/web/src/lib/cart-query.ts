import { queryOptions } from '@tanstack/react-query'
import { getCart } from '@/lib/commerce'

export const cartQuery = queryOptions({
  queryKey: ['cart'] as const,
  queryFn: () => getCart(),
  staleTime: 15_000,
})
