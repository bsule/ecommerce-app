import { createServerFn } from '@tanstack/react-start'
import {
  getCookie,
  getRequestUrl,
  setCookie,
} from '@tanstack/react-start/server'
import { z } from 'zod'

const theme = z.enum(['system', 'light', 'dark'])

export const getPreferences = createServerFn().handler(() => ({
  theme: theme.catch('system').parse(getCookie('theme')),
  origin: new URL(process.env.SITE_URL ?? getRequestUrl()).origin,
}))

export const setTheme = createServerFn({ method: 'POST' })
  .validator(theme)
  .handler(({ data }) => {
    setCookie('theme', data, {
      path: '/',
      sameSite: 'lax',
      maxAge: 365 * 86400,
    })
  })
