import { apiError, errorMessage } from '@/lib/api/errors'
import { createServerFn } from '@tanstack/react-start'
import { getCookie } from '@tanstack/react-start/server'
import { z } from 'zod'
import {
  sessionClient,
  authenticatedClient,
  forgetSession,
  mergeGuestCart,
  rememberCart,
  rememberSession,
} from '@/server/session.server'

const credentials = z.object({
  username: z.string().trim().min(1).max(150),
  password: z.string().min(1),
})
const registration = credentials.extend({
  email: z.email(),
  first_name: z.string().max(150),
  last_name: z.string().max(150),
  password2: z.string().min(1),
})
const line = z.object({
  item_id: z.number().int().positive(),
  quantity: z.number().int().nonnegative(),
})

export const getSession = createServerFn().handler(async () => {
  const client = await sessionClient()
  const result = await client.GET('/api/users/me/')
  if (result.response.status === 401) {
    if (getCookie('ec_access') || getCookie('ec_refresh')) forgetSession()
    return null
  }
  if (!result.data)
    throw apiError(
      result.response,
      result.error,
      'Account details are unavailable.',
    )
  return result.data
})

export const signIn = createServerFn({ method: 'POST' })
  .validator(credentials)
  .handler(async ({ data }) => {
    const result = await authenticatedClient().POST('/api/users/login/', {
      body: data,
    })
    if (!result.data)
      return { error: errorMessage(result.error, 'Sign in failed.') }
    rememberSession(result.data)
    await mergeGuestCart(result.data.access)
    return { user: result.data.user }
  })

export const signUp = createServerFn({ method: 'POST' })
  .validator(registration)
  .handler(async ({ data }) => {
    const client = authenticatedClient()
    const result = await client.POST('/api/users/register/', { body: data })
    if (!result.data)
      return { error: errorMessage(result.error, 'Registration failed.') }
    const login = await client.POST('/api/users/login/', {
      body: { username: data.username, password: data.password },
    })
    if (!login.data) return { error: 'Account created. Sign in to continue.' }
    rememberSession(login.data)
    await mergeGuestCart(login.data.access)
    return { user: login.data.user }
  })

export const signOut = createServerFn({ method: 'POST' }).handler(async () => {
  const refresh = getCookie('ec_refresh')
  if (refresh) {
    const client = await sessionClient()
    await client.POST('/api/users/logout/', { body: { refresh } })
  }
  forgetSession()
  rememberCart(null)
})

export const getCart = createServerFn().handler(async () => {
  const client = await sessionClient()
  const result = await client.GET('/api/cart/')
  if (!result.data) throw new Error('Cart is unavailable.')
  return result.data
})

export const addLine = createServerFn({ method: 'POST' })
  .validator(line.extend({ quantity: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const client = await sessionClient()
    const result = await client.POST('/api/cart/lines/', { body: data })
    if (!result.data)
      return { error: errorMessage(result.error, 'Unable to add the product.') }
    rememberCart(result.data.token)
    return { cart: result.data }
  })

export const setLine = createServerFn({ method: 'POST' })
  .validator(line)
  .handler(async ({ data }) => {
    const client = await sessionClient()
    const result = await client.PATCH('/api/cart/lines/{item_id}/', {
      params: { path: { item_id: data.item_id } },
      body: { quantity: data.quantity },
    })
    if (!result.data)
      return { error: errorMessage(result.error, 'Unable to update the cart.') }
    rememberCart(result.data.token)
    return { cart: result.data }
  })

export const getQuote = createServerFn().handler(async () => {
  const client = await sessionClient()
  const result = await client.GET('/api/orders/quote/')
  if (!result.data)
    return { error: errorMessage(result.error, 'Quote unavailable.') }
  return { quote: result.data }
})

export const getOrders = createServerFn().handler(async () => {
  const client = await sessionClient()
  const result = await client.GET('/api/orders/')
  if (!result.data) throw new Error('Orders are unavailable.')
  return result.data
})

export const getOrder = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data }) => {
    const client = await sessionClient()
    const result = await client.GET('/api/orders/{number}/', {
      params: { path: { number: data } },
    })
    if (result.response.status === 404) return null
    if (!result.data) throw new Error('Order details are unavailable.')
    return result.data
  })

const Address = z.object({
  full_name: z.string().min(1).max(200),
  line1: z.string().min(1).max(200),
  line2: z.string().max(200),
  city: z.string().min(1).max(100),
  region: z.string().min(1).max(100),
  postal_code: z.string().min(1).max(32),
  country: z.string().regex(/^[A-Z]{2}$/),
})

export const placeOrder = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      key: z.uuid(),
      email: z.email(),
      shipping_address: Address,
      payment: z.object({
        card_number: z.string().regex(/^[0-9]{13,19}$/),
        exp_month: z.number().int().min(1).max(12),
        exp_year: z.number().int().min(2000),
        cvc: z.string().regex(/^[0-9]{3,4}$/),
        name_on_card: z.string().min(1).max(200),
      }),
    }),
  )
  .handler(async ({ data: { key, ...body } }) => {
    const client = await sessionClient()
    const result = await client.POST('/api/orders/', {
      params: { header: { 'Idempotency-Key': key } },
      body,
    })
    if (!result.data)
      return { error: errorMessage(result.error, 'Unable to place the order.') }
    return { order: result.data }
  })

export const updateProfile = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      first_name: z.string().max(150),
      last_name: z.string().max(150),
      email: z.email(),
    }),
  )
  .handler(async ({ data }) => {
    const client = await sessionClient()
    const result = await client.PATCH('/api/users/me/', { body: data })
    return result.data
      ? { user: result.data }
      : { error: errorMessage(result.error, 'Unable to update your profile.') }
  })

export const changePassword = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      current_password: z.string().min(1),
      new_password: z.string().min(8),
    }),
  )
  .handler(async ({ data }) => {
    const client = await sessionClient()
    const result = await client.POST('/api/users/me/password/', { body: data })
    return result.response.ok
      ? { ok: true }
      : { error: errorMessage(result.error, 'Unable to change your password.') }
  })

export const getPaymentConfig = createServerFn().handler(async () => {
  const api = await sessionClient()
  const result = await api.GET('/api/payments/config/')
  if (!result.data) throw new Error('Payment configuration is unavailable.')
  return result.data
})

export const beginStripePayment = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      key: z.uuid(),
      email: z.email(),
      shipping_address: Address,
    }),
  )
  .handler(async ({ data: { key, ...body } }) => {
    const api = await sessionClient()
    const result = await api.POST('/api/payments/stripe/intent/', {
      body,
      params: { header: { 'Idempotency-Key': key } },
    })
    if (!result.data)
      return { error: errorMessage(result.error, 'Unable to prepare payment.') }
    return { order: result.data.order }
  })

export const resumeStripePayment = createServerFn({ method: 'POST' })
  .validator(z.string().min(1))
  .handler(async ({ data: number }) => {
    const api = await sessionClient()
    const result = await api.GET('/api/payments/stripe/intent/{number}/', {
      params: { path: { number } },
    })
    if (result.response.status === 404) return null
    if (!result.data) throw new Error('Unable to load payment details.')
    return result.data
  })

export const requestPasswordReset = createServerFn({ method: 'POST' })
  .validator(z.object({ email: z.email() }))
  .handler(async ({ data }) => {
    const result = await authenticatedClient().POST(
      '/api/users/password-reset/',
      { body: data },
    )
    if (result.response.status !== 204)
      return {
        error: errorMessage(
          result.error,
          'The reset email could not be requested. Try again shortly.',
        ),
      }
    return { error: null }
  })

export const confirmPasswordReset = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      uid: z.string().min(1).max(64),
      token: z.string().min(1).max(128),
      new_password: z.string().min(1),
    }),
  )
  .handler(async ({ data }) => {
    const result = await authenticatedClient().POST(
      '/api/users/password-reset/confirm/',
      { body: data },
    )
    if (result.response.status !== 204)
      return {
        error: errorMessage(
          result.error,
          'The password could not be changed. Ask for a new link.',
        ),
      }
    return { error: null }
  })
