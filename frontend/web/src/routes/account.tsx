import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useRouter,
} from '@tanstack/react-router'
import { ProfileForms } from '@/components/ProfileForms'
import { Price } from '@/components/ProductCard'
import { getOrders, getSession, signOut } from '@/lib/commerce'

export const Route = createFileRoute('/account')({
  loader: async () => {
    const user = await getSession()
    if (!user) throw redirect({ to: '/login' })
    return { user, orders: await getOrders() }
  },
  component: Account,
})

function Account() {
  const { user, orders } = Route.useLoaderData()
  const router = useRouter()
  const client = useQueryClient()
  const logout = useMutation({
    mutationFn: () => signOut(),
    onSuccess: async () => {
      await client.resetQueries({ queryKey: ['cart'] })
      await router.navigate({ to: '/' })
      await router.invalidate()
    },
  })
  return (
    <main className="content collection">
      <h1>Your account</h1>
      {user.is_staff && <Link to="/admin">Store dashboard</Link>}
      <ProfileForms user={user} />
      <p>
        {user.first_name} {user.last_name}
      </p>
      <p>{user.email}</p>
      <button
        type="button"
        className="button"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Sign out
      </button>
      {logout.error && <p role="alert">Unable to sign out. Try again.</p>}
      <section className="collection">
        <h2>Orders</h2>
        {orders.count === 0 ? (
          <p>No orders yet.</p>
        ) : (
          <ul>
            {orders.results.map((order) => (
              <li key={order.number} className="cart-line">
                <Link to="/order/$number" params={{ number: order.number }}>
                  {order.number}
                </Link>
                <span>{order.status}</span>
                <Price price={order.total} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
