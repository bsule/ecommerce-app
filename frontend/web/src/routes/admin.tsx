import {
  createFileRoute,
  Link,
  notFound,
  Outlet,
  redirect,
} from '@tanstack/react-router'
import { getSession } from '@/lib/commerce'

export const Route = createFileRoute('/admin')({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const user = await getSession()
    if (!user)
      throw redirect({ to: '/login', search: { redirect: location.pathname } })
    if (!user.is_staff) throw notFound()
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex,nofollow' }] }),
  component: StaffLayout,
})

function StaffLayout() {
  return (
    <main className="content collection">
      <nav className="category-nav" aria-label="Store administration">
        <Link to="/admin">Dashboard</Link>
        <Link to="/admin/products" search={{}}>
          Products
        </Link>
        <Link to="/admin/orders" search={{}}>
          Orders
        </Link>
      </nav>
      <Outlet />
    </main>
  )
}
