import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { requestPasswordReset } from '@/lib/commerce'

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
    <main className="market-main market-error">
      <section className="market-card">
        <h1>Reset your password</h1>
        {sent ? (
          <p role="status">
            If an account uses that email, a reset link is on its way. The link
            works once.
          </p>
        ) : (
          <form
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault()
              const data = new FormData(event.currentTarget)
              mutation.mutate(String(data.get('email') ?? ''))
            }}
          >
            <p>Enter the email on your account and we will send a link.</p>
            <label>
              Email
              <input required type="email" name="email" autoComplete="email" />
            </label>
            {(mutation.data?.error || mutation.error) && (
              <p role="alert">
                {mutation.data?.error ??
                  'The reset email could not be requested. Try again shortly.'}
              </p>
            )}
            <button
              type="submit"
              className="market-button"
              disabled={mutation.isPending}
            >
              Send reset link
            </button>
          </form>
        )}
        <Link to="/services/login">Back to sign in</Link>
      </section>
    </main>
  )
}
