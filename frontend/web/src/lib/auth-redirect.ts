import { z } from 'zod'

const internalDestination =
  /^\/(?:checkout|cart|wishlist|account|admin(?:\/(?:orders|products))?|(?:order|confirmation|payment)\/[A-Za-z0-9-]+)$/

export const authSearch = z.object({
  redirect: z.string().regex(internalDestination).optional().catch(undefined),
})

export const marketplaceAuthSearch = z.object({
  redirect: z
    .string()
    .regex(
      /^\/services\/(?:appointments|apply|jobs(?:\?category=[A-Za-z0-9%+._-]+)?|staff|workspace(?:\/[A-Za-z0-9_-]+)?|[A-Za-z0-9_-]+\/book(?:\?date=\d{4}-\d{2}-\d{2}(?:&start=[A-Za-z0-9%.:_-]+)?)?)$/,
    )
    .optional()
    .catch(undefined),
})
