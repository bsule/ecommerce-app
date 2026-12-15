import { createFileRoute } from '@tanstack/react-router'
import { authSearch } from '@/lib/auth-redirect'
import { AuthForm } from '@/components/AuthForm'

export const Route = createFileRoute('/login')({
  validateSearch: authSearch,
  component: Login,
})

function Login() {
  const { redirect } = Route.useSearch()
  return <AuthForm destination={redirect} />
}
