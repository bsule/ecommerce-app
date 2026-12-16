import { createFileRoute } from '@tanstack/react-router'
import { marketplaceAuthSearch } from '@/lib/auth-redirect'
import { AuthForm } from '@/components/AuthForm'

export const Route = createFileRoute('/services/login')({
  validateSearch: marketplaceAuthSearch,
  component: Login,
})

function Login() {
  const { redirect } = Route.useSearch()
  return <AuthForm marketplace destination={redirect} />
}
