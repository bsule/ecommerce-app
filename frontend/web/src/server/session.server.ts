import {
  deleteCookie,
  getCookie,
  getRequestIP,
  getRequest,
  setCookie,
} from '@tanstack/react-start/server'
import { django } from './django.server'

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
})

export function rememberSession(tokens: { access: string; refresh: string }) {
  setCookie('ec_access', tokens.access, { ...cookieOptions(), maxAge: 3600 })
  setCookie('ec_refresh', tokens.refresh, {
    ...cookieOptions(),
    maxAge: 30 * 86400,
  })
}

export function forgetSession() {
  deleteCookie('ec_access', cookieOptions())
  deleteCookie('ec_refresh', cookieOptions())
}

export function rememberCart(token: string | null) {
  if (token)
    setCookie('ec_cart', token, { ...cookieOptions(), maxAge: 30 * 86400 })
  else deleteCookie('ec_cart', cookieOptions())
}

export function authenticatedClient(access?: string) {
  const api = django()
  const token = access ?? getCookie('ec_access')
  const cart = getCookie('ec_cart')
  const ip = getRequestIP()
  api.use({
    onRequest({ request }) {
      if (token) request.headers.set('Authorization', `Bearer ${token}`)
      if (cart) request.headers.set('X-Cart-Token', cart)
      if (ip) request.headers.set('X-Forwarded-For', ip)
      return request
    },
  })
  return api
}

const refreshes = new WeakMap<Request, ReturnType<typeof refreshAccess>>()

function refreshAccess(refresh: string) {
  return django().POST('/api/users/token/refresh/', { body: { refresh } })
}

export async function sessionClient() {
  const refresh = getCookie('ec_refresh')
  if (!refresh) return authenticatedClient()
  const access = getCookie('ec_access')
  if (access) return authenticatedClient(access)
  const request = getRequest()
  let pending = refreshes.get(request)
  if (!pending) {
    pending = refreshAccess(refresh)
    refreshes.set(request, pending)
  }
  const response = await pending
  if (response.data) {
    rememberSession({ access: response.data.access, refresh })
    return authenticatedClient(response.data.access)
  }
  if (response.response.status === 401) forgetSession()
  return authenticatedClient()
}

export async function mergeGuestCart(access: string) {
  const token = getCookie('ec_cart')
  if (!token) return
  const result = await authenticatedClient(access).POST('/api/cart/merge/', {
    body: { token },
  })
  if (result.data) rememberCart(null)
}
