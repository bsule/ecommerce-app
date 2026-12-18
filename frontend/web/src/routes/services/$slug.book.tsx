import { useState } from 'react'
import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { z } from 'zod'
import {
  appointmentClock,
  appointmentTime,
  availability,
  dayInZone,
  dayKey,
  formatTimeZone,
  formatTimeZoneShort,
  requestBooking,
} from '@/lib/appointments'
import { servicePrice, serviceQuery } from '@/lib/services'
import { getSession } from '@/lib/commerce'

const bookingSearch = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
  start: z.string().max(40).optional().catch(undefined),
})

const notesKey = (slug: string) => `localstead:booking-notes:${slug}`

function formatDayLabel(day: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`))
}

export const Route = createFileRoute('/services/$slug/book')({
  validateSearch: bookingSearch,
  ssr: 'data-only',
  loader: async ({ params, context }) => {
    const [service, session] = await Promise.all([
      context.queryClient.ensureQueryData(serviceQuery(params.slug)),
      getSession(),
    ])
    return {
      signedIn: Boolean(session),
      today: dayKey(0, service.timezone),
      latest: dayKey(60, service.timezone),
    }
  },
  component: BookingForm,
})

function BookingForm() {
  const { slug } = Route.useParams()
  const search = Route.useSearch()
  const { today, latest, signedIn } = Route.useLoaderData()
  const { data: service } = useSuspenseQuery(serviceQuery(slug))
  const navigate = useNavigate()
  const rawEarliestDay = service.earliest_start
    ? dayInZone(service.earliest_start, service.timezone)
    : ''
  const earliestDay =
    rawEarliestDay && rawEarliestDay >= today && rawEarliestDay <= latest
      ? rawEarliestDay
      : ''
  const [day, setDay] = useState(search.date ?? (earliestDay || today))
  const [start, setStart] = useState(search.start ?? '')
  // Restores notes typed before a sign-in redirect. The form renders on the
  // client only (ssr: 'data-only'), so sessionStorage is available here.
  const [notes, setNotes] = useState(
    () => window.sessionStorage.getItem(notesKey(slug)) ?? '',
  )
  const [key, setKey] = useState('')
  const [stale, setStale] = useState(false)
  const query = useQuery({
    queryKey: ['service-availability', slug, day],
    queryFn: () => availability({ data: { slug, first: day, last: day } }),
    enabled: Boolean(day),
  })
  const signIn = () => {
    window.sessionStorage.setItem(notesKey(slug), notes)
    const params = new URLSearchParams({ date: day })
    if (start) params.set('start', start)
    void navigate({
      to: '/services/login',
      search: { redirect: `/services/${slug}/book?${params}` },
    })
  }
  const send = useMutation({
    mutationFn: (request_key: string) =>
      requestBooking({ data: { slug, start, notes, request_key } }),
    onSuccess: (result) => {
      if (result.ok) {
        window.sessionStorage.removeItem(notesKey(slug))
        return
      }
      if (result.code === 'not_authenticated') return signIn()
      if (result.code === 'slot_unavailable') {
        setStale(true)
        setStart('')
        setKey('')
        void query.refetch()
      }
    },
  })
  const deadlineHours = 24
  if (send.data?.ok)
    return (
      <section className="market-card market-book-panel" aria-live="polite">
        <h2>Request sent — not confirmed yet</h2>
        <p>
          {service.provider} will confirm, decline or suggest another time
          within {deadlineHours} hours (or before the appointment, if sooner).
          You’ll see the answer under My appointments.
        </p>
        <Link className="market-button" to="/services/appointments">
          View my appointments
        </Link>
      </section>
    )
  const selectable = query.data?.starts.includes(start) ?? false
  return (
    <form
      className="market-card market-book-panel"
      onSubmit={(event) => {
        event.preventDefault()
        if (!signedIn) return signIn()
        const requestKey = key || crypto.randomUUID()
        setKey(requestKey)
        setStale(false)
        send.mutate(requestKey)
      }}
    >
      <h2>Choose a time</h2>
      <div className="market-date-row">
        <label>
          Date
          <input
            required
            type="date"
            min={today}
            max={latest}
            value={day}
            onChange={(event) => {
              setDay(event.target.value)
              setStart('')
              setKey('')
            }}
          />
        </label>
        {earliestDay && day !== earliestDay && (
          <button
            type="button"
            className="market-link-button"
            onClick={() => {
              setDay(earliestDay)
              setStart('')
              setKey('')
            }}
          >
            Jump to next opening ({formatDayLabel(earliestDay)})
          </button>
        )}
      </div>
      <div aria-live="polite">
        {query.isFetching ? (
          <p role="status">Checking times…</p>
        ) : query.isError ? (
          <p role="alert">
            Couldn’t load times. Choose the date again or retry.
          </p>
        ) : query.data?.starts.length ? (
          <fieldset className="market-slots">
            <legend>
              Available times · {formatDayLabel(day)} (
              {formatTimeZoneShort(query.data.timezone)})
            </legend>
            {query.data.starts.map((value) => (
              <label key={value}>
                <input
                  required
                  type="radio"
                  name="start"
                  checked={start === value}
                  onChange={() => {
                    setStart(value)
                    setKey('')
                  }}
                />{' '}
                <span>{appointmentClock(value, query.data.timezone)}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="market-slots-empty">
            No times on this date. Try another day.
          </p>
        )}
      </div>
      {stale && (
        <p role="alert">
          That time was just taken. Pick another time below — your notes are
          still here.
        </p>
      )}
      <label>
        Notes for the workshop (optional)
        <textarea
          maxLength={1000}
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value)
            setKey('')
          }}
        />
      </label>
      <section className="market-disclosure" aria-label="Before you request">
        <h3>Before you request</h3>
        <ul>
          <li>
            Price: {servicePrice.format(service.price_cents / 100)}, paid to the
            provider. Nothing is charged now.
          </li>
          <li>
            {service.duration_minutes} minutes · Drop-off at {service.provider}{' '}
            ({service.neighborhood}). Drop-off instructions are shared once the
            appointment is confirmed.
          </li>
          <li>
            {selectable
              ? `Requested time: ${appointmentTime(start, service.timezone)} (${formatTimeZoneShort(service.timezone)}).`
              : `Times are shown in ${formatTimeZone(service.timezone)}.`}
          </li>
          <li>
            This is a request. The provider has {deadlineHours} hours (or until
            the start time, if sooner) to confirm it.
          </li>
          <li>
            Free cancellation until {service.cancellation_hours} hours before
            the start.
          </li>
        </ul>
      </section>
      {send.isError && <p role="alert">Could not send the request.</p>}
      {send.data?.ok === false &&
        send.data.code !== 'slot_unavailable' &&
        send.data.code !== 'not_authenticated' && (
          <p role="alert">{send.data.message}</p>
        )}
      <button
        className="market-button"
        disabled={!selectable || send.isPending}
      >
        {signedIn ? 'Request appointment' : 'Sign in to request'}
      </button>
    </form>
  )
}
