import { createFileRoute } from '@tanstack/react-router'
import { marketplaceAuthSearch } from '@/lib/auth-redirect'
import { MarketplaceAuthForm } from '@/components/MarketplaceAuth'

export const Route = createFileRoute('/services/signup')({
  validateSearch: marketplaceAuthSearch,
  head: () => ({ meta: [{ title: 'Create your account | Localstead' }] }),
  component: Signup,
})

function Signup() {
  const { redirect } = Route.useSearch()
  return <MarketplaceAuthForm signup destination={redirect} />
}
