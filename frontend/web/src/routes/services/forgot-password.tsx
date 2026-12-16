import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { requestPasswordReset } from '@/lib/commerce'
import { AuthShell } from '@/components/MarketplaceAuth'

export const Route = createFileRoute('/services/forgot-password')({
  head: () => ({ meta: [{ title: 'Reset your password | Localstead' }] }),
  component: ForgotPassword,
})

function ForgotPassword() {
  const mutation = useMutation({
    mutationFn: (email: string) => requestPasswordReset({ data: { email } }),
  })
  const sent = mutation.data && !mutation.data.error
  return (
    <AuthShell
      title="Reset your password"
      intro="Enter the email on your account and we’ll send a link that works once."
    >
      {sent ? (
        <p role="status" className="market-auth-notice">
          If an account uses that email, a reset link is on its way. The link
          works once.
        </p>
      ) : (
        <form
          className="market-auth-form"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            mutation.mutate(String(data.get('email') ?? ''))
          }}
        >
          <label>
            Email
            <input required type="email" name="email" autoComplete="email" />
          </label>
          {(mutation.data?.error || mutation.error) && (
            <p role="alert" className="market-auth-error">
              {mutation.data?.error ??
                'The reset email could not be requested. Try again shortly.'}
            </p>
          )}
          <button
            type="submit"
            className="market-button market-auth-submit"
            disabled={mutation.isPending}
          >
            Send reset link
          </button>
        </form>
      )}
      <p className="market-auth-switch">
        Remembered it? <Link to="/services/login">Back to sign in</Link>
      </p>
    </AuthShell>
  )
}
