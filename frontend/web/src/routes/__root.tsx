import { ProfileMenu } from '@/components/ProfileMenu'
import { DepartmentMenu } from '@/components/DepartmentMenu'
import { CartLauncher } from '@/components/CartLauncher'
import { getPreferences } from '@/lib/theme'
import { SearchPalette } from '@/components/SearchPalette'
import {
  createRootRouteWithContext,
  HeadContent,
  Link,
  Scripts,
  useRouterState,
} from '@tanstack/react-router'
import type { QueryClient } from '@tanstack/react-query'
import { Heart } from 'lucide-react'
import type { ReactNode } from 'react'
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
  const marketplace = useRouterState({
    select: (state) =>
      state.matches.some((match) => match.routeId === '/services'),
  })
  return (
    <html lang="en" data-theme={theme}>
      <head>
        <HeadContent />
        <link
          rel="icon"
          type="image/svg+xml"
          href={marketplace ? '/localstead-favicon.svg' : '/favicon.svg'}
        />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        {!marketplace && (
          <header className="top">
            <div className="content top-inner">
              <Link className="logo" to="/" search={{ shop: true }}>
                Ecom<span>.</span>
              </Link>
              <div className="header-search-slot">
                <SearchPalette />
              </div>
              <div className="header-tools">
                <Link aria-label="Wishlist" to="/wishlist" title="Wishlist">
                  <Heart size={20} />
                </Link>
                <CartLauncher />
                <ProfileMenu theme={theme} />
              </div>
            </div>
            <nav className="content shop-nav" aria-label="Shop">
              <DepartmentMenu />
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
              <Link to="/services">Local services</Link>
            </nav>
          </header>
        )}
        <div id="main">{children}</div>
        {!marketplace && (
          <footer className="content footer">
            <Link className="logo" to="/" search={{ shop: true }}>
              Ecom<span>.</span>
            </Link>
            <small>Free shipping on orders over $100</small>
          </footer>
        )}
        <Scripts />
      </body>
    </html>
  )
}
