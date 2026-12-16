import { useState } from 'react'
import { reportServiceReview } from '@/lib/service-reviews'
import { ServicePaymentPanel } from '@/components/ServicePaymentPanel'
import { ServiceReviewForm } from '@/components/ServiceReviewForm'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import {
  alternativeStarts,
  appointmentTime,
  bookingAction,
  raiseIssue,
} from '@/lib/appointments'
import { servicePrice } from '@/lib/services'
import type { components } from '@/lib/api/schema.gen'

type Booking = components['schemas']['BookingSummary']
type Action = components['schemas']['ActionWriteRequest']['action']
type Reason = NonNullable<components['schemas']['ActionWriteRequest']['reason']>

const buttonLabels: Partial<Record<Action, string>> = {
  confirm: 'Confirm',
  decline: 'Decline',
  complete: 'Mark complete',
  accept: 'Accept new time',
  reject: 'Keep original time',
}

const reasons: Record<Reason, string> = {
  schedule: 'Schedule changed',
  no_longer_needed: 'Service no longer needed',
  provider_unavailable: 'Provider unavailable',
  other: 'Other reason',
}

function statusLabel(booking: Booking, now: number) {
  if (booking.status === 'requested' && Date.parse(booking.deadline) <= now)
    return 'expired'
  return booking.status
}

function nextStep(booking: Booking, now: number, provider: boolean) {
  const { timezone: zone } = booking
  const proposal =
    booking.proposed_start &&
    booking.proposed_deadline &&
    Date.parse(booking.proposed_deadline) > now
  if (proposal)
    return provider
      ? `Waiting for the customer to answer your new time by ${appointmentTime(booking.proposed_deadline!, zone)}.`
      : `The provider suggested a new time. Answer by ${appointmentTime(booking.proposed_deadline!, zone)} or it lapses.`
  if (booking.status === 'requested' && Date.parse(booking.deadline) > now)
    return provider
      ? `Respond by ${appointmentTime(booking.deadline, zone)} or the request expires.`
      : `Requested, not confirmed yet. The provider has until ${appointmentTime(booking.deadline, zone)} to respond.`
  if (booking.status === 'confirmed' && Date.parse(booking.start) > now)
    return provider
      ? 'Confirmed. Nothing else is needed until the appointment.'
      : `Confirmed. Free cancellation until ${appointmentTime(booking.cancel_by, zone)}.`
  if (booking.status === 'confirmed')
    return provider
      ? 'Mark the appointment complete once the work is done.'
      : 'Waiting for the provider to mark the work complete.'
  return null
}

function DateTile({ start, zone }: { start: string; zone: string }) {
  const date = new Date(start)
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }).format(
      date,
    )
  return (
    <span className="market-date-tile" aria-hidden="true">
      <span>{part({ month: 'short' })}</span>
      <strong>{part({ day: 'numeric' })}</strong>
    </span>
  )
}

export function ServiceAppointments({
  bookings,
  provider = false,
  now,
}: {
  bookings: Booking[]
  provider?: boolean
  now: number
}) {
  const router = useRouter()
  const mutation = useMutation({
    mutationFn: bookingAction,
    onSettled: () => router.invalidate(),
  })
  if (!bookings.length) return <p>No appointments yet.</p>
  return (
    <div className="market-appointments">
      {(mutation.data || mutation.isError) && (
        <p role="alert">
          {mutation.data ?? 'Could not update the appointment.'}
        </p>
      )}
      {bookings.map((booking) => {
        const allowed = new Set(booking.allowed_actions)
        const buttons = booking.allowed_actions.filter(
          (action): action is Action =>
            action in buttonLabels && action !== 'cancel',
        )
        const step = nextStep(booking, now, provider)
        const run = (
          action: Action,
          extra: { start?: string; reason?: Reason } = {},
        ) =>
          mutation.mutate({
            data: {
              id: booking.id,
              version: booking.version,
              action,
              ...extra,
            },
          })
        return (
          <article
            className="market-card market-appt"
            data-status={statusLabel(booking, now)}
            key={booking.id}
          >
            <div className="market-appt-head">
              <DateTile start={booking.start} zone={booking.timezone} />
              <div className="market-appt-title">
                <p className="market-provider">
                  <span className="market-status">
                    {statusLabel(booking, now)}
                  </span>{' '}
                  · {booking.provider_name}
                </p>
                <h3>{booking.title}</h3>
                <p className="market-appt-meta">
                  {appointmentTime(booking.start, booking.timezone)} ·{' '}
                  {booking.timezone}
                  {booking.in_home ? ' · In-home' : ' · Drop-off'}
                </p>
              </div>
              <p className="market-appt-price">
                {servicePrice.format(booking.price_cents / 100)}
              </p>
            </div>
            {step && <p className="market-next-step">{step}</p>}
            {booking.proposed_start && (
              <p>
                Suggested new time:{' '}
                {appointmentTime(booking.proposed_start, booking.timezone)}
              </p>
            )}
            {booking.instructions && (
              <p>
                <strong>
                  {booking.in_home
                    ? 'Arrival instructions'
                    : 'Drop-off instructions'}
                </strong>{' '}
                · {booking.instructions}
              </p>
            )}
            {booking.service_address && (
              <p>Service address · {booking.service_address}</p>
            )}
            {provider && booking.staff_name && (
              <p>Assigned to {booking.staff_name}</p>
            )}
            {booking.notes && <p>Customer notes · {booking.notes}</p>}
            {buttons.length > 0 && (
              <div className="market-actions market-appt-actions">
                {buttons.map((action) => (
                  <button
                    key={action}
                    className={
                      action === 'decline' || action === 'reject'
                        ? 'market-button-quiet'
                        : 'market-button'
                    }
                    disabled={mutation.isPending}
                    onClick={() => run(action)}
                  >
                    {buttonLabels[action]}
                  </button>
                ))}
              </div>
            )}
            <details className="market-listing-editor">
              <summary>Agreed terms</summary>
              <p>Included:</p>
              <ul>
                {booking.scope
                  .split('\n')
                  .filter(Boolean)
                  .map((item) => (
                    <li key={item}>{item}</li>
                  ))}
              </ul>
              {booking.exclusions && (
                <>
                  <p>Not included:</p>
                  <ul>
                    {booking.exclusions
                      .split('\n')
                      .filter(Boolean)
                      .map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                  </ul>
                </>
              )}
              <p>
                Customers can cancel up to {booking.cancellation_hours} hours
                before the start.
              </p>
            </details>
            {!provider && booking.status === 'completed' && (
              <ServiceReviewForm
                key={booking.review ? 'existing' : 'new'}
                booking={booking}
              />
            )}
            {!provider && booking.rebook && (
              <Rebook rebook={booking.rebook} paid={booking.price_cents} />
            )}
            {provider && booking.review && (
              <ProviderReview review={booking.review} />
            )}
            <ServicePaymentPanel booking={booking} provider={provider} />
            <AppointmentHelp id={booking.id} />
            {booking.events.length > 0 && (
              <details className="market-listing-editor">
                <summary>Appointment history</summary>
                <ul>
                  {booking.events.map((event) => (
                    <li key={event.id}>
                      {event.action.replaceAll('_', ' ')} ·{' '}
                      {appointmentTime(event.created_at, booking.timezone)}
                      {event.delivery &&
                        ` · email ${deliveryLabel[event.delivery]}`}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {allowed.has('cancel') && (
              <details className="market-listing-editor">
                <summary>Cancel appointment</summary>
                <form
                  className="market-actions"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const reason = new FormData(event.currentTarget).get(
                      'reason',
                    )
                    if (typeof reason === 'string' && reason in reasons)
                      run('cancel', { reason: reason as Reason })
                  }}
                >
                  <label>
                    Reason
                    <select name="reason" required defaultValue="">
                      <option value="" disabled>
                        Choose a reason
                      </option>
                      {Object.entries(reasons)
                        .filter(([value]) =>
                          provider
                            ? value !== 'no_longer_needed'
                            : value !== 'provider_unavailable',
                        )
                        .map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    className="market-button"
                    disabled={mutation.isPending}
                  >
                    Confirm cancellation
                  </button>
                </form>
              </details>
            )}
            {!provider &&
              booking.status === 'confirmed' &&
              !allowed.has('cancel') &&
              Date.parse(booking.start) > now && (
                <p>
                  The free cancellation window has closed. Contact the provider
                  to change this appointment.
                </p>
              )}
            {allowed.has('propose') && (
              <ProposeTime
                booking={booking}
                pending={mutation.isPending}
                propose={(start) => run('propose', { start })}
              />
            )}
          </article>
        )
      })}
    </div>
  )
}

function localDay(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).format(new Date(value))
}

function ProposeTime({
  booking,
  pending,
  propose,
}: {
  booking: Booking
  pending: boolean
  propose: (start: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState(() =>
    localDay(booking.start, booking.timezone),
  )
  const options = useQuery({
    queryKey: ['alternatives', booking.id, booking.version, day],
    queryFn: () =>
      alternativeStarts({ data: { id: booking.id, first: day, last: day } }),
    enabled: open && /^\d{4}-\d{2}-\d{2}$/.test(day),
  })
  return (
    <details
      className="market-listing-editor"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Suggest another time</summary>
      <form
        className="market-book-panel"
        onSubmit={(event) => {
          event.preventDefault()
          const start = new FormData(event.currentTarget).get('start')
          if (typeof start === 'string' && start) propose(start)
        }}
      >
        <label>
          Date ({booking.timezone})
          <input
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </label>
        {options.isPending && open && <p role="status">Loading open times…</p>}
        {options.isError && (
          <p role="alert">Open times could not be loaded. Try another date.</p>
        )}
        {options.data && options.data.starts.length === 0 && (
          <p>No open times on this date.</p>
        )}
        {options.data && options.data.starts.length > 0 && (
          <label>
            New start
            <select name="start" required defaultValue="">
              <option value="" disabled>
                Choose a time
              </option>
              {options.data.starts.map((start) => (
                <option key={start} value={start}>
                  {appointmentTime(start, booking.timezone)}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className="market-button"
          disabled={pending || !options.data?.starts.length}
        >
          Send new time
        </button>
      </form>
    </details>
  )
}

function Rebook({
  rebook,
  paid,
}: {
  rebook: NonNullable<Booking['rebook']>
  paid: number
}) {
  if (!rebook.available)
    return (
      <p>This service is no longer offered, so it can’t be booked again.</p>
    )
  if (rebook.in_home)
    return (
      <Link className="market-back" to="/services/jobs">
        Request another in-home quote
      </Link>
    )
  if (!rebook.slug) return null
  return (
    <p>
      <Link
        className="market-back"
        to="/services/$slug"
        params={{ slug: rebook.slug }}
      >
        Book again
      </Link>
      {rebook.price_changed && (
        <>
          {' '}
          · The price is now {servicePrice.format(
            rebook.price_cents / 100,
          )}{' '}
          (you paid {servicePrice.format(paid / 100)}).
        </>
      )}
    </p>
  )
}

function ProviderReview({
  review,
}: {
  review: NonNullable<Booking['review']>
}) {
  const report = useMutation({ mutationFn: reportServiceReview })
  return (
    <details className="market-listing-editor">
      <summary>Customer review · {review.rating} / 5</summary>
      {review.comment && <p>{review.comment}</p>}
      {report.isSuccess ? (
        <p role="status">Report sent to staff.</p>
      ) : (
        <form
          className="market-book-panel"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            report.mutate({
              data: { id: review.id, reason: String(form.get('reason')) },
            })
          }}
        >
          <label>
            Reason for reporting
            <textarea required maxLength={400} name="reason" />
          </label>
          <button className="market-button" disabled={report.isPending}>
            Report review
          </button>
          {report.isError && <p role="alert">The report could not be sent.</p>}
        </form>
      )}
    </details>
  )
}

const issueKinds = {
  no_show: 'Someone didn’t show up',
  quality: 'Problem with the work',
  payment: 'Payment problem',
  wrong_status: 'The status is wrong',
  other: 'Something else',
} as const

function AppointmentHelp({ id }: { id: number }) {
  const send = useMutation({ mutationFn: raiseIssue })
  return (
    <details className="market-listing-editor">
      <summary>Get help from Localstead</summary>
      {send.data?.ok ? (
        <p role="status">
          Sent. Staff will review it and reply here with the outcome.
        </p>
      ) : (
        <form
          className="market-book-panel"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const kind = String(form.get('kind'))
            if (!(kind in issueKinds)) return
            send.mutate({
              data: {
                id,
                kind: kind as keyof typeof issueKinds,
                description: String(form.get('description')),
              },
            })
          }}
        >
          <label>
            What went wrong?
            <select name="kind" required defaultValue="">
              <option value="" disabled>
                Choose one
              </option>
              {Object.entries(issueKinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Details for staff
            <textarea name="description" required maxLength={1000} />
          </label>
          <button className="market-button" disabled={send.isPending}>
            Send to staff
          </button>
          {send.data && !send.data.ok && (
            <p role="alert">{send.data.message}</p>
          )}
        </form>
      )}
    </details>
  )
}

const deliveryLabel = {
  queued: 'queued',
  retrying: 'retrying',
  sent: 'sent',
  skipped: 'off in your settings',
  failed: 'could not be delivered',
} as const
