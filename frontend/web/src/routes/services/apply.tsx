import { useState } from 'react'
import { BadgeCheck, ClipboardList, Rocket } from 'lucide-react'
import { PageHeader } from '@/components/MarketplacePage'
import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'
import { providerApplication } from '@/lib/appointments'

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
  loader: () => providerApplication(),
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
    <main className="market-main market-page">
      <PageHeader
        eyebrow="For workshops"
        title="Offer a service"
        intro="Tell us about your business. Staff review every application before your services go live."
      />
      <div className="market-page-grid">
        <section className="market-card market-form-card">
          {application && (
            <p
              role="status"
              className="market-status-line"
              data-status={
                application.status === 'approved'
                  ? 'confirmed'
                  : application.status === 'returned'
                    ? 'requested'
                    : 'completed'
              }
            >
              Application status ·{' '}
              {application.status === 'returned'
                ? 'Changes requested'
                : application.status}
            </p>
          )}
          {application?.reason && (
            <p className="market-banner">{application.reason}</p>
          )}
          {application?.status === 'approved' && (
            <Link className="market-button" to="/services/workspace">
              Open provider workspace
            </Link>
          )}
          {application?.status === 'submitted' && (
            <p className="market-hint">
              Staff will review your application before you can publish
              services.
            </p>
          )}
          {application?.status === 'draft' && (
            <p className="market-hint">
              Draft saved. Staff only see it once you submit.
            </p>
          )}
          {(!application ||
            application.status === 'returned' ||
            application.status === 'draft') && (
            <form
              className="market-form"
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
                  if (zip?.reportValidity())
                    event.currentTarget.reportValidity()
                }
              }}
            >
              <div className="market-form-row">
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
              </div>
              <label>
                Contact email
                <input
                  name="contact_email"
                  type="email"
                  required
                  defaultValue={application?.contact_email}
                />
              </label>
              <div className="market-form-row">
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
              </div>
              <div className="market-form-row">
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
                    onInput={(event) =>
                      event.currentTarget.setCustomValidity('')
                    }
                  />
                </label>
              </div>
              {submit.isError && (
                <p role="alert" className="market-banner">
                  Couldn’t submit the application. Check your details and try
                  again.
                </p>
              )}
              {submit.data === 'draft' && (
                <p role="status" className="market-banner market-banner-ok">
                  Draft saved.
                </p>
              )}
              {draftProblem && (
                <p role="alert" className="market-banner">
                  Fix the email or ZIP codes before saving a draft.
                </p>
              )}
              <div className="market-button-row">
                <button
                  type="button"
                  className="market-button-quiet"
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
                <button className="market-button" disabled={submit.isPending}>
                  Submit application
                </button>
              </div>
            </form>
          )}
        </section>
        <aside className="market-page-side">
          <section className="market-side-card" aria-labelledby="apply-next">
            <h2 id="apply-next">What happens next</h2>
            <ol className="market-steps market-steps-compact">
              <li data-done={application ? true : undefined}>
                <ClipboardList size={18} aria-hidden="true" />
                <div>
                  <strong>Apply</strong>
                  <span>Business details, categories and ZIP coverage.</span>
                </div>
              </li>
              <li
                data-done={
                  application?.status === 'approved' ? true : undefined
                }
              >
                <BadgeCheck size={18} aria-hidden="true" />
                <div>
                  <strong>Staff review</strong>
                  <span>
                    Staff check every application and may ask for changes.
                  </span>
                </div>
              </li>
              <li>
                <Rocket size={18} aria-hidden="true" />
                <div>
                  <strong>Publish and get booked</strong>
                  <span>Add a listing, set hours and confirm requests.</span>
                </div>
              </li>
            </ol>
          </section>
        </aside>
      </div>
    </main>
  )
}
