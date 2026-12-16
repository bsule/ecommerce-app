import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { providerList } from '@/lib/appointments'
import { getSession } from '@/lib/commerce'

export const Route = createFileRoute('/services/workspace/')({
  loader: async () => {
    if (!(await getSession()))
      throw redirect({
        to: '/services/login',
        search: { redirect: '/services/workspace' },
      })
    return providerList()
  },
  component: WorkspaceList,
})

function WorkspaceList() {
  const providers = Route.useLoaderData()
  return (
    <main className="market-main market-detail">
      <h1>Provider workspace</h1>
      {providers.length ? (
        <div className="market-grid">
          {providers.map((provider) => (
            <Link
              className="market-card"
              key={provider.slug}
              to="/services/workspace/$provider"
              params={{ provider: provider.slug }}
            >
              <h2>{provider.name}</h2>
              <p>Calendar and requests</p>
            </Link>
          ))}
        </div>
      ) : (
        <p>No approved provider workspaces are linked to your account.</p>
      )}
    </main>
  )
}
