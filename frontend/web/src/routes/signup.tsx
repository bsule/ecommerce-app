import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { AuthForm } from '@/components/AuthForm'

export const Route = createFileRoute('/signup')({
  validateSearch: z.object({
    redirect: z.literal('/checkout').optional().catch(undefined),
  }),
  component: Signup,
})

function Signup() {
  const { redirect } = Route.useSearch()
  return <AuthForm signup destination={redirect} />
}
