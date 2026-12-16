import { useState } from 'react'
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
  categories: z.array(z.string().trim().min(1).max(60)).max(10),
  operating_mode: z.enum(['drop_off', 'in_home', 'both']),
  zip_codes: z
    .array(z.string().regex(/^\d{5}$/))
    .min(1)
    .max(30),
})

const draft = details.partial().extend({
  zip_codes: z.array(z.string().regex(/^\d{5}$/)).max(30),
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
  .validator(
    z.discriminatedUnion('submit', [
      details.extend({ submit: z.literal(true) }),
      draft.extend({ submit: z.literal(false) }),
    ]),
  )
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result = await api.PUT('/api/provider/application/', {
      body: data as typeof data & z.infer<typeof details>,
    })
    if (!result.data) throw new Error('Application could not be saved.')
    return result.data.status
  })

function readForm(form: HTMLFormElement) {
  const data = new FormData(form)
  const list = (name: string) =>
    String(data.get(name) ?? '')
      .split(/[\n,]+/)
      .map((value) => value.trim())
      .filter(Boolean)
  const text = (name: string) => String(data.get(name) ?? '').trim()
  return {
    name: text('name'),
    neighborhood: text('neighborhood'),
    contact_email: text('contact_email'),
    category: text('category'),
    categories: list('categories'),
    operating_mode: (text('operating_mode') || 'drop_off') as
      'drop_off' | 'in_home' | 'both',
    zip_codes: list('zip_codes'),
  }
}

export const Route = createFileRoute('/services/apply')({
  loader: () => loadApplication(),
  component: Apply,
})

function Apply() {
  const application = Route.useLoaderData()
  const router = useRouter()
  const [draftProblem, setDraftProblem] = useState(false)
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
        {application?.status === 'draft' && (
          <p>Draft saved. Staff only see it once you submit.</p>
        )}
        {(!application ||
          application.status === 'returned' ||
          application.status === 'draft') && (
          <form
            className="market-book-panel"
            onSubmit={(event) => {
              event.preventDefault()
              const parsed = details.safeParse(readForm(event.currentTarget))
              if (parsed.success)
                submit.mutate({ data: { ...parsed.data, submit: true } })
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
              Other categories (optional, comma separated)
              <input
                name="categories"
                maxLength={600}
                defaultValue={application?.categories
                  ?.filter((value) => value !== application.category)
                  .join(', ')}
              />
            </label>
            <label>
              How you work
              <select
                name="operating_mode"
                defaultValue={application?.operating_mode ?? 'drop_off'}
              >
                <option value="drop_off">Customers drop items off</option>
                <option value="in_home">I visit customers</option>
                <option value="both">Both</option>
              </select>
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
            <div className="market-actions">
              <button className="market-button" disabled={submit.isPending}>
                Submit application
              </button>
              <button
                type="button"
                disabled={submit.isPending}
                onClick={(event) => {
                  const form = event.currentTarget.form
                  if (!form) return
                  const parsed = draft.safeParse(
                    Object.fromEntries(
                      Object.entries(readForm(form)).filter(
                        ([, value]) => value !== '',
                      ),
                    ),
                  )
                  setDraftProblem(!parsed.success)
                  if (parsed.success)
                    submit.mutate({ data: { ...parsed.data, submit: false } })
                }}
              >
                Save draft
              </button>
            </div>
            {submit.data === 'draft' && <p role="status">Draft saved.</p>}
            {draftProblem && (
              <p role="alert">
                Fix the email or ZIP codes before saving a draft.
              </p>
            )}
          </form>
        )}
      </section>
    </main>
  )
}
