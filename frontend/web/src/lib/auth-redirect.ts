import { z } from 'zod'

const internalDestination =
  /^\/(?:checkout|cart|wishlist|account|admin(?:\/(?:orders|products))?|(?:order|confirmation|payment)\/[A-Za-z0-9-]+)$/

export const authSearch = z.object({
  redirect: z.string().regex(internalDestination).optional().catch(undefined),
})
