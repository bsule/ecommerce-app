import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { z } from 'zod'
import { confirmPasswordReset } from '@/lib/commerce'
import { AuthShell } from '@/components/MarketplaceAuth'

export const Route = createFileRoute('/services/reset-password')({
  validateSearch: z.object({
    uid: z.string().max(64).optional().catch(undefined),
    token: z.string().max(128).optional().catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: 'Choose a new password | Localstead' },
      { name: 'referrer', content: 'no-referrer' },
    ],
  }),
  component: ResetPassword,
})

function ResetPassword() {
  const { uid, token } = Route.useSearch()
  const mutation = useMutation({
    mutationFn: (password: string) =>
      confirmPasswordReset({
        data: { uid: uid ?? '', token: token ?? '', new_password: password },
      }),
  })
  const done = mutation.data && !mutation.data.error
  return (
    <AuthShell
      title="Choose a new password"
      intro="Pick something you don’t use anywhere else."
    >
      {!uid || !token ? (
        <p role="alert" className="market-auth-error">
          This reset link is incomplete.{' '}
          <Link to="/services/forgot-password">Ask for a new one</Link>.
        </p>
      ) : done ? (
        <p role="status" className="market-auth-notice">
          Your password has changed. <Link to="/services/login">Sign in</Link>{' '}
          with the new password.
        </p>
      ) : (
        <form
          className="market-auth-form"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            mutation.mutate(String(data.get('password') ?? ''))
          }}
        >
          <label>
            New password
            <input
              required
              type="password"
              name="password"
              autoComplete="new-password"
            />
          </label>
          {(mutation.data?.error || mutation.error) && (
            <p role="alert" className="market-auth-error">
              {mutation.data?.error ??
                'The password could not be changed. Ask for a new link.'}{' '}
              <Link to="/services/forgot-password">Request another link</Link>
            </p>
          )}
          <button
            type="submit"
            className="market-button market-auth-submit"
            disabled={mutation.isPending}
          >
            Save password
          </button>
        </form>
      )}
    </AuthShell>
  )
}
