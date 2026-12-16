import { ThemePicker } from '@/components/ThemePicker'
import { DepartmentMenu } from '@/components/DepartmentMenu'
import { CartLauncher } from '@/components/CartLauncher'
import { getPreferences } from '@/lib/theme'
import { SearchPalette } from '@/components/SearchPalette'
import {
  ClientOnly,
  createRootRouteWithContext,
  HeadContent,
  Link,
  Scripts,
} from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'
import { Heart, UserRound } from 'lucide-react'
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
            <div className="header-tools">
              <ClientOnly>
                <SearchPalette />
              </ClientOnly>
              <Link aria-label="Wishlist" to="/wishlist" title="Wishlist">
                <Heart size={20} />
              </Link>
              <Link
                aria-label="Your account"
                to="/account"
                title="Your account"
              >
                <UserRound size={20} />
              </Link>
              <ClientOnly>
                <CartLauncher />
              </ClientOnly>
              <ClientOnly>
                <ThemePicker theme={theme} />
              </ClientOnly>
            </div>
          </div>
          <nav className="content shop-nav" aria-label="Shop">
            <ClientOnly>
              <DepartmentMenu />
            </ClientOnly>
            <Link
              to="/search"
              search={{}}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              Shop all
            </Link>
            <Link to="/collections/$name" params={{ name: 'new-arrivals' }}>
              New arrivals
            </Link>
            <Link to="/collections/$name" params={{ name: 'best-sellers' }}>
              Best sellers
            </Link>
            <Link
              className="nav-deals"
              to="/collections/$name"
              params={{ name: 'deals' }}
            >
              Deals
            </Link>
          </nav>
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
