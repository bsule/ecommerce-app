import { useState } from 'react'
import { PageHeader } from '@/components/MarketplacePage'
import { useMutation } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useRouter,
} from '@tanstack/react-router'
import type { components } from '@/lib/api/schema.gen'
import { appointmentTime } from '@/lib/appointments'
import {
  decideApplication,
  loadStaffQueue,
  resolveReport,
  staffBookingAction,
  staffPaymentAction,
  staffQueues,
  staffSearch,
  type StaffQueue,
} from '@/lib/marketplace-staff'
import { servicePrice } from '@/lib/services'

type Schemas = components['schemas']

export const Route = createFileRoute('/services/staff')({
  validateSearch: staffSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const data = await loadStaffQueue({ data: deps })
    if (data.status === 'signed_out')
      throw redirect({
        to: '/services/login',
        search: { redirect: '/services/staff' },
      })
    return data
  },
  head: () => ({ meta: [{ title: 'Marketplace staff | Localstead' }] }),
  component: StaffPage,
})

const queueLabels: Record<StaffQueue, string> = {
  applications: 'Applications',
  reports: 'Reports',
  bookings: 'Appointments',
  payments: 'Payments',
}

function StaffPage() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  if (data.status !== 'ok')
    return (
      <main className="market-main market-detail">
        <h1>Marketplace staff</h1>
        <p role="alert">
          Your account doesn’t have marketplace staff access. Ask an
          administrator to add you to the Marketplace support or Marketplace
          operations group.
        </p>
      </main>
    )
  const { summary } = data
  const counts: Record<StaffQueue, number> = {
    applications: summary.applications,
    reports: summary.reports,
    bookings: summary.issues,
    payments: summary.payments,
  }
  return (
    <main className="market-main market-page market-staff">
      <PageHeader
        eyebrow="Localstead staff"
        title="Marketplace staff"
        intro={
          summary.can_manage
            ? 'You can review and act on every queue. Each decision records your name and reason.'
            : 'Read-only access. Ask an operations teammate to act on these items.'
        }
      />
      <WorkerHealth worker={summary.worker} />
      <nav
        className="market-ws-tabs market-staff-tabs"
        aria-label="Staff queues"
      >
        {staffQueues.map((queue) => (
          <Link
            key={queue}
            to="/services/staff"
            search={{ queue, show: 'open' }}
            aria-current={search.queue === queue ? 'page' : undefined}
          >
            {queueLabels[queue]}{' '}
            <span className="market-count">{counts[queue]}</span>
          </Link>
        ))}
      </nav>
      {search.queue !== 'applications' && (
        <p className="market-staff-filter">
          <Link
            to="/services/staff"
            search={{
              ...search,
              show: search.show === 'open' ? 'all' : 'open',
            }}
          >
            {search.show === 'open'
              ? 'Show resolved and all items'
              : 'Show only items needing attention'}
          </Link>
        </p>
      )}
      {search.queue === 'applications' && (
        <Applications rows={data.applications} canManage={summary.can_manage} />
      )}
      {search.queue === 'reports' && (
        <Reports rows={data.reports} canManage={summary.can_manage} />
      )}
      {search.queue === 'bookings' && (
        <Bookings rows={data.bookings} canManage={summary.can_manage} />
      )}
      {search.queue === 'payments' && (
        <Payments rows={data.payments} canManage={summary.can_manage} />
      )}
    </main>
  )
}

function useStaffMutation<T>(
  fn: (input: { data: T }) => Promise<string | null>,
) {
  const router = useRouter()
  return useMutation({
    mutationFn: fn,
    onSuccess: (error) => {
      if (!error) void router.invalidate()
    },
  })
}

function Empty() {
  return <p className="market-empty">Nothing needs attention here.</p>
}

function History({ events }: { events: Schemas['StaffEvent'][] }) {
  if (!events.length) return null
  return (
    <details className="market-listing-editor">
      <summary>History</summary>
      <ul>
        {events.map((event, index) => (
          <li key={index}>
            {event.action} · {event.actor ?? 'system'}
            {event.note && ` · ${event.note}`} ·{' '}
            {appointmentTime(event.created_at, 'UTC')} UTC
          </li>
        ))}
      </ul>
    </details>
  )
}

function Applications({
  rows,
  canManage,
}: {
  rows: Schemas['StaffApplication'][]
  canManage: boolean
}) {
  const decide = useStaffMutation(decideApplication)
  if (!rows.length) return <Empty />
  return (
    <div className="market-appointments">
      {decide.data && <p role="alert">{decide.data}</p>}
      {rows.map((row) => (
        <article className="market-card" key={row.id}>
          <p className="market-provider">
            Revision {row.revision} · from {row.applicant}
          </p>
          <h2>{row.name}</h2>
          <p>
            {row.neighborhood} · {row.contact_email}
          </p>
          <p>
            {(row.categories?.length ? row.categories : [row.category]).join(
              ', ',
            )}{' '}
            · {row.operating_mode?.replace('_', '-')} · ZIP{' '}
            {row.zip_codes.join(', ')}
          </p>
          <History events={row.history} />
          {canManage && (
            <form
              className="market-book-panel"
              onSubmit={(event) => {
                event.preventDefault()
                const form = new FormData(event.currentTarget)
                const submitter = (event.nativeEvent as SubmitEvent)
                  .submitter as HTMLButtonElement | null
                const decision = submitter?.value
                if (
                  decision !== 'approved' &&
                  decision !== 'returned' &&
                  decision !== 'rejected'
                )
                  return
                decide.mutate({
                  data: {
                    id: row.id,
                    decision,
                    reason: String(form.get('reason') ?? ''),
                  },
                })
              }}
            >
              <label>
                Reason shown to the applicant (required to return or reject)
                <textarea name="reason" maxLength={2000} />
              </label>
              <div className="market-actions">
                <button
                  className="market-button"
                  value="approved"
                  disabled={decide.isPending}
                >
                  Approve
                </button>
                <button value="returned" disabled={decide.isPending}>
                  Return for changes
                </button>
                <button value="rejected" disabled={decide.isPending}>
                  Reject
                </button>
              </div>
            </form>
          )}
        </article>
      ))}
    </div>
  )
}

function Reports({
  rows,
  canManage,
}: {
  rows: Schemas['StaffReport'][]
  canManage: boolean
}) {
  const resolve = useStaffMutation(resolveReport)
  if (!rows.length) return <Empty />
  return (
    <div className="market-appointments">
      {resolve.data && <p role="alert">{resolve.data}</p>}
      {rows.map((row) => (
        <article className="market-card" key={`${row.kind}-${row.id}`}>
          <p className="market-provider">
            {row.kind === 'review' ? 'Review report' : 'Listing report'} · by{' '}
            {row.reporter} · {row.visible ? 'currently public' : 'hidden'}
          </p>
          <h2>{row.subject}</h2>
          {row.detail && <blockquote>{row.detail}</blockquote>}
          <p>Reason: {row.reason}</p>
          {row.resolved_at ? (
            <p>
              Resolved by {row.resolved_by} · {row.resolution}
            </p>
          ) : (
            canManage && (
              <NoteActions
                pending={resolve.isPending}
                actions={[
                  [
                    'hide',
                    row.kind === 'review' ? 'Hide review' : 'Pause listing',
                  ],
                  ['keep', 'Keep public'],
                ]}
                submit={(action, note) =>
                  resolve.mutate({
                    data: { kind: row.kind, id: row.id, action, note },
                  })
                }
              />
            )
          )}
        </article>
      ))}
    </div>
  )
}

function NoteActions<A extends string>({
  actions,
  pending,
  submit,
}: {
  actions: [A, string][]
  pending: boolean
  submit: (action: A, note: string) => void
}) {
  return (
    <form
      className="market-book-panel"
      onSubmit={(event) => {
        event.preventDefault()
        const submitter = (event.nativeEvent as SubmitEvent)
          .submitter as HTMLButtonElement | null
        const action = actions.find(([value]) => value === submitter?.value)
        const note = String(new FormData(event.currentTarget).get('note'))
        if (action) submit(action[0], note)
      }}
    >
      <label>
        Reason (recorded in the audit history)
        <input name="note" required maxLength={400} />
      </label>
      <div className="market-actions">
        {actions.map(([value, label], index) => (
          <button
            key={value}
            value={value}
            className={index === 0 ? 'market-button' : undefined}
            disabled={pending}
          >
            {label}
          </button>
        ))}
      </div>
    </form>
  )
}

function Bookings({
  rows,
  canManage,
}: {
  rows: Schemas['StaffBooking'][]
  canManage: boolean
}) {
  const act = useStaffMutation(staffBookingAction)
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <div className="market-appointments">
      <form
        className="market-actions"
        role="search"
        onSubmit={(event) => {
          event.preventDefault()
          const q = String(new FormData(event.currentTarget).get('q')).trim()
          void navigate({
            search: { ...search, show: 'all', q: q || undefined },
          })
        }}
      >
        <label>
          Find an appointment (ID, provider or customer username)
          <input name="q" defaultValue={search.q} maxLength={60} />
        </label>
        <button>Search</button>
      </form>
      {act.data && <p role="alert">{act.data}</p>}
      {!rows.length && <Empty />}
      {rows.map((row) => (
        <article className="market-card" key={row.id}>
          <p className="market-provider">
            #{row.id} · {row.status} · {row.provider_name} · customer{' '}
            {row.customer}
          </p>
          <h2>{row.title}</h2>
          <p>
            {appointmentTime(row.start, row.timezone)} · {row.timezone} ·{' '}
            {servicePrice.format(row.price_cents / 100)}
            {row.in_home ? ' · In-home' : ''}
          </p>
          {row.issues.map((issue) => (
            <section key={issue.id} className="market-disclosure">
              <h3>
                {issue.kind.replace('_', ' ')} · from {issue.reporter}
              </h3>
              <p>{issue.description}</p>
              {issue.resolved_at ? (
                <p>
                  Resolved by {issue.resolved_by} · {issue.resolution}
                </p>
              ) : (
                canManage && (
                  <NoteActions
                    pending={act.isPending}
                    actions={[['resolve_issue', 'Mark resolved']]}
                    submit={(action, note) =>
                      act.mutate({
                        data: { id: row.id, action, note, issue: issue.id },
                      })
                    }
                  />
                )
              )}
            </section>
          ))}
          <History events={row.history} />
          {canManage && row.staff_actions.length > 0 && (
            <NoteActions
              pending={act.isPending}
              actions={row.staff_actions.map((action) => [
                action,
                action === 'cancel'
                  ? 'Cancel appointment'
                  : 'Reopen (reverse completion)',
              ])}
              submit={(action, note) =>
                act.mutate({ data: { id: row.id, action, note } })
              }
            />
          )}
        </article>
      ))}
    </div>
  )
}

function Payments({
  rows,
  canManage,
}: {
  rows: Schemas['StaffPayment'][]
  canManage: boolean
}) {
  if (!rows.length) return <Empty />
  return (
    <div className="market-appointments">
      {rows.map((row) => (
        <PaymentRow key={row.booking} row={row} canManage={canManage} />
      ))}
    </div>
  )
}

function PaymentRow({
  row,
  canManage,
}: {
  row: Schemas['StaffPayment']
  canManage: boolean
}) {
  const act = useStaffMutation(staffPaymentAction)
  // One key per attempt; a retry after a timeout reuses it so nothing is doubled.
  const [key, setKey] = useState(() => crypto.randomUUID())
  const held = row.captured_cents - row.refunded_cents - row.paid_out_cents
  const money = (cents: number) => servicePrice.format(cents / 100)
  return (
    <article className="market-card">
      <p className="market-provider">
        Appointment #{row.booking} · {row.booking_status} · {row.provider_name}
        {row.processor ? ' · Stripe test mode' : ' · Sandbox'}
      </p>
      <h2>{row.title}</h2>
      <p>
        Captured {money(row.captured_cents)} · Refunded{' '}
        {money(row.refunded_cents)} · Fee {money(row.platform_fee_cents)} · Paid
        out {money(row.paid_out_cents)} ({row.payout_status})
      </p>
      {row.latest_refund_status && (
        <p>Latest Stripe refund: {row.latest_refund_status}</p>
      )}
      {row.refund_due && (
        <p role="note">
          Cancelled with money still held. Policy suggests refunding{' '}
          {money(row.suggested_refund_cents)}.
        </p>
      )}
      {row.problems.length === 0 && (
        <p>Journal reconciled with the booking and processor records.</p>
      )}
      {row.problems.length > 0 && (
        <ul aria-label="Reconciliation problems">
          {row.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <History events={row.journal} />
      {act.data && <p role="alert">{act.data}</p>}
      {act.isSuccess && !act.data && <p role="status">Saved.</p>}
      {canManage && held > 0 && !row.paid_out_cents && (
        <form
          className="market-book-panel"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            act.mutate(
              {
                data: {
                  booking: row.booking,
                  processor: row.processor,
                  action: 'refund',
                  amount_cents: Math.round(Number(form.get('amount')) * 100),
                  reason: String(form.get('reason')),
                  key,
                },
              },
              { onSuccess: (error) => !error && setKey(crypto.randomUUID()) },
            )
          }}
        >
          <div className="market-actions">
            <label>
              Refund amount (USD)
              <input
                name="amount"
                type="number"
                min="0.01"
                step="0.01"
                max={held / 100}
                defaultValue={
                  row.suggested_refund_cents
                    ? row.suggested_refund_cents / 100
                    : undefined
                }
                required
              />
            </label>
            <label>
              Reason (required)
              <input name="reason" required maxLength={400} />
            </label>
            <button className="market-button" disabled={act.isPending}>
              Refund
            </button>
          </div>
        </form>
      )}
      {canManage &&
        row.booking_status === 'completed' &&
        held > 0 &&
        row.payout_status !== 'paid' && (
          <button
            className="market-button"
            disabled={act.isPending}
            onClick={() =>
              act.mutate(
                {
                  data: {
                    booking: row.booking,
                    processor: row.processor,
                    action: 'payout',
                    reason: '',
                    key,
                  },
                },
                { onSuccess: (error) => !error && setKey(crypto.randomUUID()) },
              )
            }
          >
            {row.processor
              ? row.payout_status === 'failed'
                ? 'Retry Stripe transfer'
                : 'Send Stripe test transfer'
              : 'Record sandbox payout'}
          </button>
        )}
    </article>
  )
}

const workerLabels = {
  ok: 'Background jobs are running.',
  stale:
    'Background jobs have stopped checking in. Restart the service worker.',
  failing: 'The last background job run failed. Check the worker logs.',
  missing:
    'The background worker has never run. Start it with run_service_jobs.',
} as const

function WorkerHealth({
  worker,
}: {
  worker: {
    state: keyof typeof workerLabels
    last_run_at: string | null
    queued_notifications: number
    failed_notifications: number
  }
}) {
  return (
    <p
      role={worker.state === 'ok' ? 'status' : 'alert'}
      className="market-health"
      data-state={worker.state}
    >
      <span className="market-health-dot" aria-hidden="true" />
      {workerLabels[worker.state]}{' '}
      {worker.last_run_at &&
        `Last run ${new Date(worker.last_run_at).toLocaleString()}. `}
      {worker.queued_notifications} emails waiting,{' '}
      {worker.failed_notifications} undeliverable.
    </p>
  )
}
