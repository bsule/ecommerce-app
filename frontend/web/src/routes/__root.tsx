import { DepartmentMenu } from '@/components/DepartmentMenu'
import { CartLauncher } from '@/components/CartLauncher'
import { getPreferences, setTheme } from '@/lib/theme'
import { SearchPalette } from '@/components/SearchPalette'
import {
  ClientOnly,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Link,
  Scripts,
} from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'
import { Heart, UserCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import '@fontsource-variable/geist'
import style from '@/styles/app.css?url'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    loader: () => getPreferences(),
    head: () => ({
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { title: 'Ecom' },
      ],
      links: [{ rel: 'stylesheet', href: style }],
    }),
    shellComponent: RootDocument,
  },
)

function RootDocument({ children }: { children: ReactNode }) {
  const { theme } = Route.useLoaderData()
  const router = useRouter()
  return (
    <html lang="en" data-theme={theme}>
      <head>
        <HeadContent />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="top">
          <div className="content top-inner">
            <Link className="logo" to="/">
              Ecom<span>.</span>
            </Link>
            <nav aria-label="Shop">
              <ClientOnly>
                <DepartmentMenu />
              </ClientOnly>
              <Link to="/search" search={{}}>
                Shop all
              </Link>
              <Link to="/collections/$name" params={{ name: 'deals' }}>
                Deals
              </Link>
              <Link to="/collections/$name" params={{ name: 'new-arrivals' }}>
                New arrivals
              </Link>
            </nav>
            <Link aria-label="Wishlist" to="/wishlist">
              <Heart size={22} />
            </Link>
            <Link aria-label="Your account" to="/account">
              <UserCircle size={22} />
            </Link>
            <ClientOnly>
              <CartLauncher />
            </ClientOnly>
            <ClientOnly>
              <SearchPalette />
              <select
                aria-label="Color theme"
                value={theme}
                onChange={async (event) => {
                  const value = event.target.value
                  if (
                    value === 'light' ||
                    value === 'dark' ||
                    value === 'system'
                  ) {
                    await setTheme({ data: value })
                    await router.invalidate()
                  }
                }}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </ClientOnly>
          </div>
        </header>
        <div id="main">{children}</div>
        <footer className="content footer">
          <Link className="logo" to="/">
            Ecom<span>.</span>
          </Link>
          <small>Free shipping on orders over $100</small>
        </footer>
        <Scripts />
      </body>
    </html>
  )
}
