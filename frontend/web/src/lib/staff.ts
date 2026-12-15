import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'

const pageInput = z.number().int().positive()

export const staffStats = createServerFn().handler(async () => {
  const api = await sessionClient()
  const result = await api.GET('/api/admin/stats/')
  if (!result.data) throw new Error('Unable to load staff statistics.')
  return result.data
})

export const staffProducts = createServerFn()
  .validator(pageInput)
  .handler(async ({ data: page }) => {
    const api = await sessionClient()
    const result = await api.GET('/api/admin/products/', {
      params: { query: { page, page_size: 48 } },
    })
    if (!result.data) throw new Error('Unable to load products.')
    return result.data
  })

export const updateStaffProduct = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number().int().positive(),
      price: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
      stock: z.number().int().min(0).max(2147483647),
      is_active: z.boolean(),
    }),
  )
  .handler(async ({ data: { id, ...body } }) => {
    const api = await sessionClient()
    const result = await api.PATCH('/api/admin/products/{id}/', {
      params: { path: { id } },
      body,
    })
    if (!result.data)
      throw new Error('Could not save the product. Check price and stock.')
    return result.data
  })

export const staffOrders = createServerFn()
  .validator(pageInput)
  .handler(async ({ data: page }) => {
    const api = await sessionClient()
    const result = await api.GET('/api/admin/orders/', {
      params: { query: { page } },
    })
    if (!result.data) throw new Error('Unable to load orders.')
    return result.data
  })

export const shipStaffOrder = createServerFn({ method: 'POST' })
  .validator(z.string().min(1))
  .handler(async ({ data: number }) => {
    const api = await sessionClient()
    const result = await api.PATCH('/api/admin/orders/{number}/', {
      params: { path: { number } },
      body: { status: 'shipped' },
    })
    if (!result.data) throw new Error('Only paid orders can be shipped.')
    return result.data
  })

export const setStaffProductVisibility = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      ids: z.array(z.number().int().positive()).min(1).max(250),
      is_active: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.PATCH('/api/admin/products/visibility/', {
      body: data,
    })
    if (!result.data) throw new Error('Unable to update product visibility.')
    return result.data
  })
