import { useMutation } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useRouter,
} from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'

const details = z.object({
  name: z.string().trim().min(1).max(100),
  neighborhood: z.string().trim().min(1).max(100),
  contact_email: z.email(),
  category: z.string().trim().min(1).max(60),
  zip_codes: z
    .array(z.string().regex(/^\d{5}$/))
    .min(1)
    .max(30),
})

const loadApplication = createServerFn().handler(async () => {
  const api = await sessionClient()
  const result = await api.GET('/api/provider/application/')
  if (result.response.status === 404) return null
  if (result.response.status === 401)
    throw redirect({
      to: '/services/login',
      search: { redirect: '/services/apply' },
    })
  if (!result.data) throw new Error('Application could not be loaded.')
  return result.data
})

const submitApplication = createServerFn({ method: 'POST' })
  .validator(details)
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.PUT('/api/provider/application/', { body: data })
    if (!result.data) throw new Error('Application could not be submitted.')
  })

export const Route = createFileRoute('/services/apply')({
  loader: () => loadApplication(),
  component: Apply,
})

function Apply() {
  const application = Route.useLoaderData()
  const router = useRouter()
  const submit = useMutation({
    mutationFn: submitApplication,
    onSuccess: () => router.invalidate(),
  })
  return (
    <main className="market-main market-detail">
      <h1>Offer a service</h1>
      <section className="market-card market-book-panel">
        {application && (
          <p role="status">
            Application status ·{' '}
            {application.status === 'returned'
              ? 'Changes requested'
              : application.status}
          </p>
        )}
        {application?.reason && <p>{application.reason}</p>}
        {application?.status === 'approved' && (
          <Link className="market-button" to="/services/workspace">
            Open provider workspace
          </Link>
        )}
        {application?.status === 'submitted' && (
          <p>
            Staff will review your application before you can publish services.
          </p>
        )}
        {(!application || application.status === 'returned') && (
          <form
            className="market-book-panel"
            onSubmit={(event) => {
              event.preventDefault()
              const data = new FormData(event.currentTarget)
              const parsed = details.safeParse({
                ...Object.fromEntries(data),
                zip_codes: String(data.get('zip_codes'))
                  .split(/[\s,]+/)
                  .filter(Boolean),
              })
              if (parsed.success) submit.mutate({ data: parsed.data })
              else {
                const zip =
                  event.currentTarget.querySelector<HTMLInputElement>(
                    '[name="zip_codes"]',
                  )
                zip?.setCustomValidity(
                  'Enter up to 30 five-digit ZIP codes, separated by commas.',
                )
                if (zip?.reportValidity()) event.currentTarget.reportValidity()
              }
            }}
          >
            <label>
              Business name
              <input
                name="name"
                required
                maxLength={100}
                defaultValue={application?.name}
              />
            </label>
            <label>
              Neighborhood
              <input
                name="neighborhood"
                required
                maxLength={100}
                defaultValue={application?.neighborhood}
              />
            </label>
            <label>
              Contact email
              <input
                name="contact_email"
                type="email"
                required
                defaultValue={application?.contact_email}
              />
            </label>
            <label>
              Service category
              <input
                name="category"
                required
                maxLength={60}
                defaultValue={application?.category}
              />
            </label>
            <label>
              Service ZIP codes
              <input
                name="zip_codes"
                required
                placeholder="94103, 94110"
                defaultValue={application?.zip_codes.join(', ')}
                onInput={(event) => event.currentTarget.setCustomValidity('')}
              />
            </label>
            {submit.isError && (
              <p role="alert">
                Couldn’t submit the application. Check your details and try
                again.
              </p>
            )}
            <button className="market-button" disabled={submit.isPending}>
              Submit application
            </button>
          </form>
        )}
      </section>
    </main>
  )
}
