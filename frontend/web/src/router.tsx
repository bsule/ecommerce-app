import { QueryClient } from '@tanstack/react-query'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import { createRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  const queryClient = new QueryClient()
  const router = createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    defaultViewTransition: true,
    defaultPendingComponent: () => (
      <main className="content collection">
        <p className="route-loading" role="status">
          Loading page…
        </p>
      </main>
    ),
    defaultNotFoundComponent: () => (
      <main className="content">
        <h1>Page not found</h1>
      </main>
    ),
    defaultErrorComponent: () => (
      <main className="content">
        <h1>Something went wrong</h1>
        <p>Refresh to try again.</p>
      </main>
    ),
  })
  setupRouterSsrQueryIntegration({ router, queryClient })
  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
