import { createFileRoute } from '@tanstack/react-router'
import { authSearch } from '@/lib/auth-redirect'
import { AuthForm } from '@/components/AuthForm'

export const Route = createFileRoute('/signup')({
  validateSearch: authSearch,
  component: Signup,
})

function Signup() {
  const { redirect } = Route.useSearch()
  return <AuthForm signup destination={redirect} />
}
