import { createFileRoute } from '@tanstack/react-router'
import { marketplaceAuthSearch } from '@/lib/auth-redirect'
import { AuthForm } from '@/components/AuthForm'

export const Route = createFileRoute('/services/signup')({
  validateSearch: marketplaceAuthSearch,
  component: Signup,
})

function Signup() {
  const { redirect } = Route.useSearch()
  return <AuthForm marketplace signup destination={redirect} />
}
