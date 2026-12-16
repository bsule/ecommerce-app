import { ProviderProcessorAccount } from '@/components/ProviderProcessorAccount'
import { ProviderCalendarImport } from '@/components/ProviderCalendarImport'
import { ProviderTeam } from '@/components/ProviderTeam'
import { ProviderCoverage } from '@/components/ProviderCoverage'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  redirect,
  useRouter,
} from '@tanstack/react-router'
import { ServiceAppointments } from '@/components/ServiceAppointments'
import {
  providerWorkspace,
  saveProviderDay,
  saveListing,
} from '@/lib/appointments'
import type { components } from '@/lib/api/schema.gen'
import { getSession } from '@/lib/commerce'

export const Route = createFileRoute('/services/workspace/$provider')({
  loader: async ({ params }) => {
    const user = await getSession()
    if (!user)
      throw redirect({
        to: '/services/login',
        search: {
          redirect: `/services/workspace/${encodeURIComponent(params.provider)}`,
        },
      })
    return {
      ...(await providerWorkspace({ data: params.provider })),
      staff: user.is_staff,
    }
  },
  component: Workspace,
})
const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]
function clock(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
function minutes(value: string) {
  const [hours = 0, mins = 0] = value.split(':').map(Number)
  return hours * 60 + mins
}
function Workspace() {
  const { calendar, bookings, listings, today, now, staff, role, name } =
    Route.useLoaderData()
  const { provider } = Route.useParams()
  const [day, setDay] = useState('0')
  const [date, setDate] = useState('')
  const [pendingSave, setPendingSave] = useState<{
    windows: number[][]
    inherit: boolean
  } | null>(null)
  const key = date || day
  const router = useRouter()
  const save = useMutation({
    mutationFn: saveProviderDay,
    onSuccess: (result) => {
      if (!result?.affected.length) setPendingSave(null)
      router.invalidate()
    },
  })
  const submitDay = (
    windows: number[][],
    inherit: boolean,
    keep_affected = false,
  ) => {
    setPendingSave({ windows, inherit })
    save.mutate({
      data: {
        slug: provider,
        key,
        version: calendar.version,
        windows,
        inherit,
        keep_affected,
      },
    })
  }
  const canEditListings = role === 'owner' || role === 'manager'
  return (
    <main className="market-main market-detail">
      <h1>{name}</h1>
      <p>
        Provider workspace · You are signed in as{' '}
        {role === 'owner' ? 'the owner' : `a ${role}`}.
      </p>
      {canEditListings && (
        <section className="market-card">
          <h2>Listings</h2>
          <ListingEditor provider={provider} />
          {listings.map((listing) => (
            <ListingEditor
              key={`${listing.slug}:${listing.version}`}
              listing={listing}
              provider={provider}
            />
          ))}
        </section>
      )}
      <section className="market-card">
        <h2>Calendar</h2>
        <a
          href={`/services/workspace/${encodeURIComponent(provider)}/calendar`}
        >
          Download confirmed appointments (.ics)
        </a>
        <p>
          Set weekly hours or replace the hours for a specific date. All times
          are in {calendar.timezone}.
        </p>
        <ProviderCalendarImport slug={provider} version={calendar.version} />
        <div className="market-week" aria-label="Next seven calendar days">
          {Array.from({ length: 7 }, (_, i) => {
            const dateValue = new Date(`${today}T12:00:00Z`)
            dateValue.setUTCDate(dateValue.getUTCDate() + i)
            const iso = dateValue.toISOString().slice(0, 10)
            const weekday = (dateValue.getUTCDay() + 6) % 7
            const hours =
              calendar.days[iso] ?? calendar.days[String(weekday)] ?? []
            return (
              <button
                key={iso}
                type="button"
                aria-pressed={date === iso}
                onClick={() => setDate(iso)}
              >
                <strong>
                  {(weekdays[weekday] ?? '').slice(0, 3)}{' '}
                  {dateValue.getUTCDate()}
                </strong>
                <span>
                  {hours.length
                    ? hours
                        .map(
                          ([start = 0, end = 0]) =>
                            `${clock(start)}–${clock(end)}`,
                        )
                        .join(', ')
                    : 'Closed'}
                </span>
              </button>
            )
          })}
        </div>
        <div className="market-actions">
          <label>
            Weekly day
            <select
              value={day}
              onChange={(event) => {
                setDay(event.target.value)
                setDate('')
              }}
            >
              {weekdays.map((weekday, index) => (
                <option value={index} key={weekday}>
                  {weekday}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date override
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
        </div>
        <CalendarEditor
          key={`${key}:${calendar.version}`}
          initial={calendar.days[key] ?? []}
          override={Boolean(date)}
          pending={save.isPending}
          submit={(windows, inherit) => submitDay(windows, inherit)}
        />
        {save.isError && <p role="alert">The calendar could not be saved.</p>}
        {save.data && (
          <div role="alert" className="market-book-panel">
            <p>{save.data.message}</p>
            {save.data.affected.length > 0 && pendingSave && (
              <>
                <ul>
                  {save.data.affected.map((id) => {
                    const booking = bookings.find((item) => item.id === id)
                    return (
                      <li key={id}>
                        {booking
                          ? `${booking.title} · ${new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: calendar.timezone }).format(new Date(booking.start))}`
                          : `Appointment ${id}`}
                      </li>
                    )
                  })}
                </ul>
                <div className="market-actions">
                  <button
                    type="button"
                    className="market-button"
                    disabled={save.isPending}
                    onClick={() =>
                      submitDay(pendingSave.windows, pendingSave.inherit, true)
                    }
                  >
                    Save and keep these appointments
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingSave(null)
                      save.reset()
                    }}
                  >
                    Don’t save
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {save.isSuccess && save.data === null && (
          <p role="status">Calendar saved.</p>
        )}
      </section>
      <ProviderCoverage slug={provider} editable={canEditListings} />
      {role === 'owner' && <ProviderTeam slug={provider} />}
      {role === 'owner' && <ProviderProcessorAccount slug={provider} />}
      <section className="market-listings">
        <h2>Appointment requests</h2>
        <ServiceAppointments
          bookings={bookings}
          now={now}
          provider
          staff={staff}
        />
      </section>
    </main>
  )
}
function CalendarEditor({
  initial,
  override,
  pending,
  submit,
}: {
  initial: number[][]
  override: boolean
  pending: boolean
  submit: (windows: number[][], inherit: boolean) => void
}) {
  const [windows, setWindows] = useState<[string, string][]>(
    initial.map(([a = 0, b = 0]) => [clock(a), clock(b)]),
  )
  return (
    <form
      className="market-book-panel"
      onSubmit={(event) => {
        event.preventDefault()
        submit(
          windows.map(([a, b]) => [minutes(a), minutes(b)]),
          false,
        )
      }}
    >
      {windows.map(([start, end], index) => (
        <div className="market-actions" key={index}>
          <label>
            Start
            <input
              required
              type="text"
              placeholder="09:00"
              pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
              value={start}
              onChange={(event) =>
                setWindows(
                  windows.map((window, i) =>
                    i === index ? [event.target.value, end] : window,
                  ),
                )
              }
            />
          </label>
          <label>
            End
            <input
              required
              type="text"
              placeholder="17:00"
              pattern="(([01][0-9]|2[0-3]):[0-5][0-9])|24:00"
              value={end}
              onChange={(event) =>
                setWindows(
                  windows.map((window, i) =>
                    i === index ? [start, event.target.value] : window,
                  ),
                )
              }
            />
          </label>
          <button
            type="button"
            onClick={() => setWindows(windows.filter((_, i) => i !== index))}
          >
            Remove window
          </button>
        </div>
      ))}
      <div className="market-actions">
        <button
          type="button"
          onClick={() => setWindows([...windows, ['09:00', '17:00']])}
        >
          Add hours
        </button>
        <button className="market-button" disabled={pending}>
          {windows.length ? 'Save hours' : 'Save as closed'}
        </button>
        {override && (
          <button
            type="button"
            disabled={pending}
            onClick={() => submit([], true)}
          >
            Use weekly hours
          </button>
        )}
      </div>
    </form>
  )
}

function ListingEditor({
  listing,
  provider,
}: {
  listing?: components['schemas']['ProviderListingEditor']
  provider: string
}) {
  const router = useRouter()
  const save = useMutation({
    mutationFn: saveListing,
    onSuccess: () => router.invalidate(),
  })
  return (
    <details className="market-listing-editor">
      <summary>
        {listing
          ? `${listing.title} · ${listing.published ? 'Published' : 'Draft or paused'}`
          : 'Create a service draft'}
      </summary>
      {listing && (
        <Link
          to="/services/workspace/$provider/preview/$listing"
          params={{ provider, listing: listing.slug }}
        >
          Preview the customer view
        </Link>
      )}
      <form
        className="market-book-panel"
        onSubmit={(event) => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          save.mutate({
            data: {
              provider,
              listing: listing?.slug,
              category: String(values.get('category')),
              title: String(values.get('title')),
              description: String(values.get('description')),
              scope: String(values.get('scope')),
              exclusions: String(values.get('exclusions') ?? ''),
              dropoff_instructions: String(
                values.get('dropoff_instructions') ?? '',
              ),
              arrival_instructions: String(
                values.get('arrival_instructions') ?? '',
              ),
              cancellation_hours: Number(values.get('cancellation_hours')),
              in_home_cancellation_hours: Number(
                values.get('in_home_cancellation_hours'),
              ),
              version: listing?.version,
              price_cents: Math.round(Number(values.get('price')) * 100),
              duration_minutes: Number(values.get('duration')),
              published: values.has('published'),
              offers_in_home: values.has('offers_in_home'),
              buffer_before: Number(values.get('buffer_before')),
              buffer_after: Number(values.get('buffer_after')),
            },
          })
        }}
      >
        <label>
          Title
          <input
            required
            name="title"
            defaultValue={listing?.title}
            maxLength={120}
          />
        </label>
        <label>
          Category
          <input
            name="category"
            required
            maxLength={60}
            defaultValue={listing?.category}
          />
        </label>
        <label>
          Description
          <textarea
            required
            name="description"
            defaultValue={listing?.description}
          />
        </label>
        <label>
          Included work (one item per line)
          <textarea required name="scope" defaultValue={listing?.scope} />
        </label>
        <label>
          Not included (one item per line, required to publish)
          <textarea name="exclusions" defaultValue={listing?.exclusions} />
        </label>
        <label>
          Drop-off instructions (shared once confirmed)
          <textarea
            name="dropoff_instructions"
            maxLength={2000}
            defaultValue={listing?.dropoff_instructions}
          />
        </label>
        <div className="market-actions">
          <label>
            Free cancellation until (hours before, drop-off)
            <input
              name="cancellation_hours"
              type="number"
              min="0"
              max="168"
              required
              defaultValue={listing?.cancellation_hours ?? 12}
            />
          </label>
          <label>
            Free cancellation until (hours before, in-home)
            <input
              name="in_home_cancellation_hours"
              type="number"
              min="0"
              max="168"
              required
              defaultValue={listing?.in_home_cancellation_hours ?? 24}
            />
          </label>
        </div>
        <label>
          Price (USD)
          <input
            required
            name="price"
            type="number"
            min="1"
            step="0.01"
            defaultValue={listing ? listing.price_cents / 100 : undefined}
          />
        </label>
        <label>
          Duration (minutes)
          <input
            required
            name="duration"
            type="number"
            min="15"
            max="720"
            defaultValue={listing?.duration_minutes}
          />
        </label>
        <div className="market-actions">
          <label>
            Minutes before
            <input
              name="buffer_before"
              type="number"
              min="0"
              max="180"
              defaultValue={listing?.buffer_before ?? 0}
              required
            />
          </label>
          <label>
            Minutes after
            <input
              name="buffer_after"
              type="number"
              min="0"
              max="180"
              defaultValue={listing?.buffer_after ?? 0}
              required
            />
          </label>
        </div>
        <p>
          In-home appointments reserve at least 15 minutes on each side for
          travel.
        </p>
        <label>
          Accept in-home quotes
          <input
            type="checkbox"
            name="offers_in_home"
            defaultChecked={listing?.offers_in_home}
          />
        </label>
        <label>
          Arrival instructions for in-home visits (shared once confirmed)
          <textarea
            name="arrival_instructions"
            maxLength={2000}
            defaultValue={listing?.arrival_instructions}
          />
        </label>
        {listing && (
          <label>
            Published
            <input
              name="published"
              type="checkbox"
              defaultChecked={listing?.published}
            />
          </label>
        )}
        <button className="market-button" disabled={save.isPending}>
          Save listing
        </button>
        {save.isSuccess && (
          <p role={save.data ? 'alert' : 'status'}>
            {save.data ?? 'Listing saved.'}
          </p>
        )}
        {save.isError && <p role="alert">The listing could not be saved.</p>}
      </form>
    </details>
  )
}
