import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Link,
  useHydrated,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import {
  CalendarCheck,
  CircleAlert,
  Eye,
  EyeOff,
  LockKeyhole,
  Star,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { signIn, signUp } from '@/lib/commerce'

/** Two-column frame shared by the marketplace sign-in, sign-up and recovery screens. */
export function AuthShell({
  title,
  intro,
  children,
}: {
  title: string
  intro: string
  children: ReactNode
}) {
  return (
    <main className="market-main market-auth">
      <aside className="market-auth-aside">
        <p className="market-location">San Francisco pilot</p>
        <p className="market-auth-kicker">Localstead</p>
        <ul className="market-auth-points">
          <li>
            <CalendarCheck size={20} aria-hidden="true" />
            <span>
              Book exact times with local workshops, or compare private quotes.
            </span>
          </li>
          <li>
            <LockKeyhole size={20} aria-hidden="true" />
            <span>
              Your address and notes are only shared once a booking is
              confirmed.
            </span>
          </li>
          <li>
            <Star size={20} aria-hidden="true" />
            <span>Every review comes from a completed appointment.</span>
          </li>
        </ul>
      </aside>
      <section className="market-card market-auth-card">
        <h1>{title}</h1>
        <p className="market-auth-intro">{intro}</p>
        {children}
      </section>
    </main>
  )
}

/**
 * The heading stays the same on every visit. Only the line below it says where
 * the person goes next, so following different nav links doesn't relabel the page.
 */
function nextStep(destination: string | undefined, signup: boolean) {
  const path = destination ?? ''
  if (path.includes('/book'))
    return 'Your chosen time and notes are saved. You’ll go straight back to your booking.'
  if (path.startsWith('/services/apply'))
    return 'Next, you’ll continue your provider application.'
  if (path.startsWith('/services/workspace'))
    return 'Next, you’ll go to your provider workspace.'
  if (path.startsWith('/services/staff'))
    return 'Next, you’ll go to the staff queues.'
  if (path.startsWith('/services/jobs'))
    return 'Next, you’ll go back to your quote request.'
  if (path.startsWith('/services/appointments'))
    return 'Next, you’ll see your appointments.'
  return signup
    ? 'Book local services and keep every appointment in one place.'
    : 'Sign in to see your appointments, jobs and workspace.'
}

const demoAccounts = [
  ['demo-customer', 'Customer'],
  ['demo-owner', 'Workshop owner'],
  ['demo-operations', 'Marketplace staff'],
] as const

export function MarketplaceAuthForm({
  signup = false,
  destination,
}: {
  signup?: boolean
  destination?: string
}) {
  const router = useRouter()
  const navigate = useNavigate()
  const client = useQueryClient()
  const hydrated = useHydrated()
  const [visible, setVisible] = useState(false)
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
      else await navigate({ to: '/services/appointments' })
    },
  })
  const title = signup ? 'Create your account' : 'Sign in'
  const intro = nextStep(destination, signup)
  const error =
    mutation.data?.error ??
    (mutation.error ? 'Something went wrong. Please try again.' : null)
  const passwordType = visible ? 'text' : 'password'

  return (
    <AuthShell title={title} intro={intro}>
      <form
        className="market-auth-form"
        onSubmit={(event) => {
          event.preventDefault()
          mutation.mutate(new FormData(event.currentTarget))
        }}
      >
        {error && (
          <p role="alert" className="market-auth-error">
            <CircleAlert size={18} aria-hidden="true" />
            {error}
          </p>
        )}
        <label>
          Username
          <input
            required
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={150}
          />
        </label>
        {signup && (
          <>
            <label>
              Email
              <input required type="email" name="email" autoComplete="email" />
            </label>
            <div className="market-auth-pair">
              <label>
                First name
                <input name="first_name" autoComplete="given-name" />
              </label>
              <label>
                Last name
                <input name="last_name" autoComplete="family-name" />
              </label>
            </div>
          </>
        )}
        <div className="market-auth-password">
          <div className="market-auth-label-row">
            <label htmlFor="market-password">Password</label>
            {!signup && (
              <Link to="/services/forgot-password">Forgot password?</Link>
            )}
          </div>
          <div className="market-auth-reveal">
            <input
              id="market-password"
              required
              type={passwordType}
              name="password"
              autoComplete={signup ? 'new-password' : 'current-password'}
            />
            <button
              type="button"
              aria-label={visible ? 'Hide password' : 'Show password'}
              aria-pressed={visible}
              onClick={() => setVisible(!visible)}
            >
              {visible ? (
                <EyeOff size={18} aria-hidden="true" />
              ) : (
                <Eye size={18} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        {signup && (
          <label>
            Confirm password
            <input
              required
              type={passwordType}
              name="password2"
              autoComplete="new-password"
            />
          </label>
        )}
        <button
          type="submit"
          className="market-button market-auth-submit"
          disabled={!hydrated || mutation.isPending}
          aria-busy={mutation.isPending}
        >
          {signup ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <p className="market-auth-switch">
        {signup ? 'Already have an account?' : 'New to Localstead?'}{' '}
        <Link
          to={signup ? '/services/login' : '/services/signup'}
          search={{ redirect: destination }}
        >
          {signup ? 'Sign in' : 'Create an account'}
        </Link>
      </p>
      {import.meta.env.DEV && !signup && (
        <details className="market-auth-demo">
          <summary>Demo accounts (local only)</summary>
          <p>
            Password <code>Localstead-demo-2026!</code>. Created by{' '}
            <code>make marketplace-demo</code>.
          </p>
          <ul>
            {demoAccounts.map(([username, role]) => (
              <li key={username}>
                <code>{username}</code> · {role}
              </li>
            ))}
          </ul>
        </details>
      )}
    </AuthShell>
  )
}
