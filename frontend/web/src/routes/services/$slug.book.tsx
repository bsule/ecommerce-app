import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import {
  appointmentTime,
  availability,
  dayKey,
  requestBooking,
} from '@/lib/appointments'
import { serviceQuery } from '@/lib/services'
import { getSession } from '@/lib/commerce'

export const Route = createFileRoute('/services/$slug/book')({
  loader: async ({ params, context }) => {
    if (!(await getSession()))
      throw redirect({
        to: '/services/login',
        search: {
          redirect: `/services/${encodeURIComponent(params.slug)}/book`,
        },
      })
    const service = await context.queryClient.ensureQueryData(
      serviceQuery(params.slug),
    )
    return {
      today: dayKey(0, service.timezone),
      latest: dayKey(60, service.timezone),
    }
  },
  component: BookingForm,
})

function BookingForm() {
  const { slug } = Route.useParams()
  const { today, latest } = Route.useLoaderData()
  const [day, setDay] = useState(today)
  const [start, setStart] = useState('')
  const [notes, setNotes] = useState('')
  const [key, setKey] = useState('')
  const query = useQuery({
    queryKey: ['service-availability', slug, day],
    queryFn: () => availability({ data: { slug, first: day, last: day } }),
    enabled: Boolean(day),
  })
  const send = useMutation({
    mutationFn: (request_key: string) =>
      requestBooking({ data: { slug, start, notes, request_key } }),
  })
  if (send.data?.ok)
    return (
      <section className="market-card market-book-panel">
        <h2>Request sent</h2>
        <p>The workshop will confirm or suggest another time.</p>
        <Link className="market-button" to="/services/appointments">
          View my appointments
        </Link>
      </section>
    )
  return (
    <form
      className="market-card market-book-panel"
      onSubmit={(event) => {
        event.preventDefault()
        const requestKey = key || crypto.randomUUID()
        setKey(requestKey)
        send.mutate(requestKey, {
          onSuccess: (result) => {
            if (!result.ok) void query.refetch()
          },
        })
      }}
    >
      <h2>Choose a time</h2>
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
      {query.isFetching ? (
        <p role="status">Checking times…</p>
      ) : query.isError ? (
        <p role="alert">Couldn’t load times. Choose the date again or retry.</p>
      ) : query.data?.starts.length ? (
        <fieldset className="market-slots">
          <legend>Available times · {query.data.timezone}</legend>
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
              {appointmentTime(value, query.data.timezone)}
            </label>
          ))}
        </fieldset>
      ) : (
        <p>No times on this date. Try another day.</p>
      )}
      <label>
        Notes for the workshop
        <textarea
          maxLength={1000}
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value)
            setKey('')
          }}
        />
      </label>
      {(send.isError || send.data?.ok === false) && (
        <p role="alert">
          {send.data?.message ?? 'Could not send the request.'}
        </p>
      )}
      <button
        className="market-button"
        disabled={!query.data?.starts.includes(start) || send.isPending}
      >
        Request appointment
      </button>
    </form>
  )
}
