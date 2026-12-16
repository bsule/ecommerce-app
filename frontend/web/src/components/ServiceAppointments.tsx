import { reportServiceReview } from '@/lib/service-reviews'
import { ServicePaymentPanel } from '@/components/ServicePaymentPanel'
import { ServiceReviewForm } from '@/components/ServiceReviewForm'
import { useMutation } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import { appointmentTime, bookingAction } from '@/lib/appointments'
import type { components } from '@/lib/api/schema.gen'

type Booking = components['schemas']['BookingSummary']
type Action = components['schemas']['ActionWriteRequest']['action']

export function ServiceAppointments({
  bookings,
  provider = false,
  staff = false,
  now,
}: {
  bookings: Booking[]
  provider?: boolean
  staff?: boolean
  now: number
}) {
  const router = useRouter()
  const mutation = useMutation({
    mutationFn: bookingAction,
    onSuccess: () => router.invalidate(),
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
        const requested =
          booking.status === 'requested' && Date.parse(booking.deadline) > now
        const confirmed = booking.status === 'confirmed'
        const future = Date.parse(booking.start) > now
        const actions: [Action, string][] = []
        if (provider && requested)
          actions.push(['confirm', 'Confirm'], ['decline', 'Decline'])
        if (provider && confirmed && Date.parse(booking.end) <= now)
          actions.push(['complete', 'Mark complete'])
        if (
          !provider &&
          booking.proposed_start &&
          booking.proposed_deadline &&
          Date.parse(booking.proposed_deadline) > now
        )
          actions.push(
            ['accept', 'Accept new time'],
            ['reject', 'Decline new time'],
          )
        return (
          <article className="market-card" key={booking.id}>
            <p className="market-provider">
              {booking.status === 'requested' && !requested
                ? 'expired'
                : booking.status}{' '}
              · {booking.provider_name}
            </p>
            <h3>{booking.title}</h3>
            <p>
              {appointmentTime(booking.start, booking.timezone)} ·{' '}
              {booking.timezone}
            </p>
            {!provider && booking.status === 'completed' && (
              <ServiceReviewForm
                key={booking.review ? 'existing' : 'new'}
                booking={booking}
              />
            )}
            {!provider && booking.rebook_slug && (
              <Link
                className="market-back"
                to="/services/$slug"
                params={{ slug: booking.rebook_slug }}
              >
                Book again
              </Link>
            )}
            {provider && booking.review && (
              <ProviderReview review={booking.review} />
            )}
            <ServicePaymentPanel
              booking={booking}
              provider={provider}
              staff={staff}
            />
            {booking.service_address && (
              <p>Service address · {booking.service_address}</p>
            )}
            {provider && booking.staff_name && (
              <p>Assigned to {booking.staff_name}</p>
            )}
            {booking.notes && <p>{booking.notes}</p>}
            {booking.proposed_start && (
              <p>
                Alternate time:{' '}
                {appointmentTime(booking.proposed_start, booking.timezone)}
              </p>
            )}
            {booking.events.length > 0 && (
              <details className="market-listing-editor">
                <summary>Appointment history</summary>
                <ul>
                  {booking.events.map((event) => (
                    <li key={event.id}>
                      {event.action.replaceAll('_', ' ')} ·{' '}
                      {appointmentTime(event.created_at, booking.timezone)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <div className="market-actions">
              {actions.map(([action, label]) => (
                <button
                  key={action}
                  className="market-button"
                  disabled={mutation.isPending}
                  onClick={() =>
                    mutation.mutate({
                      data: {
                        id: booking.id,
                        version: booking.version,
                        action,
                      },
                    })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            {(requested || confirmed) && future && (
              <details className="market-listing-editor">
                <summary>Cancel appointment</summary>
                <form
                  className="market-actions"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const reason = new FormData(event.currentTarget).get(
                      'reason',
                    )
                    if (
                      reason !== 'schedule' &&
                      reason !== 'no_longer_needed' &&
                      reason !== 'provider_unavailable' &&
                      reason !== 'other'
                    )
                      return
                    mutation.mutate({
                      data: {
                        id: booking.id,
                        version: booking.version,
                        action: 'cancel',
                        reason,
                      },
                    })
                  }}
                >
                  <label>
                    Reason
                    <select name="reason" required defaultValue="">
                      <option value="" disabled>
                        Choose a reason
                      </option>
                      <option value="schedule">Schedule changed</option>
                      <option value="no_longer_needed">
                        Service no longer needed
                      </option>
                      <option value="provider_unavailable">
                        Provider unavailable
                      </option>
                      <option value="other">Other reason</option>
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
            {provider && (requested || confirmed) && future && (
              <form
                className="market-actions"
                onSubmit={(event) => {
                  event.preventDefault()
                  const start = String(
                    new FormData(event.currentTarget).get('start'),
                  )
                  mutation.mutate({
                    data: {
                      id: booking.id,
                      version: booking.version,
                      action: 'propose',
                      start: new Date(start).toISOString(),
                    },
                  })
                }}
              >
                <label>
                  Alternate time (your device time)
                  <input required type="datetime-local" name="start" />
                </label>
                <button className="market-button" disabled={mutation.isPending}>
                  Propose
                </button>
              </form>
            )}
          </article>
        )
      })}
    </div>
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
