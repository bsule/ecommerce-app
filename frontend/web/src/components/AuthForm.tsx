import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ClientOnly,
  Link,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { signIn, signUp } from '@/lib/commerce'

export function AuthForm({
  signup,
  destination,
  marketplace = false,
}: {
  signup?: boolean
  destination?: string
  marketplace?: boolean
}) {
  const router = useRouter()
  const navigate = useNavigate()
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      const value = (field: string) => String(data.get(field) ?? '')
      const credentials = {
        username: value('username'),
        password: value('password'),
      }
      return signup
        ? signUp({
            data: {
              ...credentials,
              email: value('email'),
              password2: value('password2'),
              first_name: value('first_name'),
              last_name: value('last_name'),
            },
          })
        : signIn({ data: credentials })
    },
    onSuccess: async (result) => {
      if (!result.user) return
      await client.resetQueries({ queryKey: ['cart'] })
      await router.invalidate()
      if (destination) await navigate({ href: destination })
      else
        await navigate({
          to: marketplace ? '/services/appointments' : '/account',
        })
    },
  })
  return (
    <main
      className={
        marketplace ? 'market-main market-error' : 'content collection'
      }
    >
      <section className={marketplace ? 'market-card' : undefined}>
        <h1>{signup ? 'Create your account' : 'Sign in'}</h1>
        <ClientOnly>
          <form
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault()
              mutation.mutate(new FormData(event.currentTarget))
            }}
          >
            <label>
              Username
              <input
                required
                name="username"
                autoComplete="username"
                maxLength={150}
              />
            </label>
            {signup && (
              <>
                <label>
                  Email
                  <input
                    required
                    type="email"
                    name="email"
                    autoComplete="email"
                  />
                </label>
                <label>
                  First name
                  <input name="first_name" autoComplete="given-name" />
                </label>
                <label>
                  Last name
                  <input name="last_name" autoComplete="family-name" />
                </label>
              </>
            )}
            <label>
              Password
              <input
                required
                type="password"
                name="password"
                autoComplete={signup ? 'new-password' : 'current-password'}
              />
            </label>
            {signup && (
              <label>
                Confirm password
                <input
                  required
                  type="password"
                  name="password2"
                  autoComplete="new-password"
                />
              </label>
            )}
            {(mutation.data?.error || mutation.error) && (
              <p role="alert">
                {mutation.data?.error ?? 'Please check the form and try again.'}
              </p>
            )}
            <button
              type="submit"
              className={marketplace ? 'market-button' : 'button'}
              disabled={mutation.isPending}
            >
              {signup ? 'Create account' : 'Sign in'}
            </button>
            {signup ? (
              <Link
                to={marketplace ? '/services/login' : '/login'}
                search={{ redirect: destination }}
              >
                Already have an account? Sign in
              </Link>
            ) : (
              <>
                <Link
                  to={marketplace ? '/services/signup' : '/signup'}
                  search={{ redirect: destination }}
                >
                  Create an account
                </Link>
                {marketplace && (
                  <Link to="/services/forgot-password">Forgot password?</Link>
                )}
              </>
            )}
          </form>
        </ClientOnly>
      </section>
    </main>
  )
}
