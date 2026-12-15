import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { AuthForm } from '@/components/AuthForm'

export const Route = createFileRoute('/login')({
  validateSearch: z.object({
    redirect: z.literal('/checkout').optional().catch(undefined),
  }),
  component: Login,
})

function Login() {
  const { redirect } = Route.useSearch()
  return <AuthForm destination={redirect} />
}
