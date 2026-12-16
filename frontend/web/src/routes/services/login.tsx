import { createFileRoute } from '@tanstack/react-router'
import { marketplaceAuthSearch } from '@/lib/auth-redirect'
import { MarketplaceAuthForm } from '@/components/MarketplaceAuth'

export const Route = createFileRoute('/services/login')({
  validateSearch: marketplaceAuthSearch,
  head: () => ({ meta: [{ title: 'Sign in | Localstead' }] }),
  component: Login,
})

function Login() {
  const { redirect } = Route.useSearch()
  return <MarketplaceAuthForm destination={redirect} />
}
