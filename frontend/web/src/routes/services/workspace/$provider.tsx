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
import {
  EmptyState,
  PageHeader,
  WorkspaceSection,
} from '@/components/MarketplacePage'
import { CalendarArrowDown, ExternalLink, Inbox, Plus, X } from 'lucide-react'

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
    return providerWorkspace({ data: params.provider })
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
  const { calendar, bookings, listings, today, now, role, name } =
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
  const sections = [
    { id: 'requests', label: 'Requests' },
    ...(canEditListings ? [{ id: 'listings', label: 'Listings' }] : []),
    { id: 'calendar', label: 'Hours' },
    { id: 'area', label: 'Service area' },
    ...(role === 'owner' ? [{ id: 'team', label: 'Team' }] : []),
  ]
  const editing = date
    ? new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${date}T12:00:00Z`))
    : `Every ${weekdays[Number(day)]}`
  return (
    <main className="market-main market-page market-ws">
      <PageHeader
        eyebrow="Provider workspace"
        title={name}
        intro={
          <>
            You’re signed in as {role === 'owner' ? 'the owner' : `a ${role}`}.
            Times are shown in {calendar.timezone}.
          </>
        }
        actions={
          <a
            className="market-button-quiet"
            href={`/services/workspace/${encodeURIComponent(provider)}/calendar`}
          >
            <CalendarArrowDown size={16} aria-hidden="true" />
            Download confirmed appointments (.ics)
          </a>
        }
      />
      <nav className="market-ws-tabs" aria-label="Workspace sections">
        {sections.map(({ id, label }) => (
          <a key={id} href={`#${id}`}>
            {label}
          </a>
        ))}
      </nav>
      <div className="market-ws-grid">
        <div className="market-ws-main">
          <WorkspaceSection
            id="requests"
            title="Appointment requests"
            count={bookings.length}
            intro="Confirm or decline new requests, and keep visits up to date."
          >
            {bookings.length ? (
              <ServiceAppointments bookings={bookings} now={now} provider />
            ) : (
              <EmptyState Icon={Inbox} title="No requests yet">
                When a customer books one of your services, the request shows up
                here for you to confirm.
              </EmptyState>
            )}
          </WorkspaceSection>
          {canEditListings && (
            <WorkspaceSection
              id="listings"
              title="Listings"
              count={listings.length}
              intro="What customers can book. Drafts stay private until you publish them."
            >
              <div className="market-ws-listings">
                {listings.map((listing) => (
                  <ListingEditor
                    key={`${listing.slug}:${listing.version}`}
                    listing={listing}
                    provider={provider}
                  />
                ))}
                <ListingEditor provider={provider} />
              </div>
            </WorkspaceSection>
          )}
          {role === 'owner' && <ProviderTeam slug={provider} />}
        </div>
        <div className="market-ws-side">
          <WorkspaceSection
            id="calendar"
            title="Calendar"
            intro="Pick a day to change just that date, or edit the weekly pattern."
          >
            <div
              className="market-week"
              aria-label="Next seven calendar days"
              role="group"
            >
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
                    data-closed={hours.length === 0 || undefined}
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
            <div className="market-form market-ws-hours">
              <div className="market-form-row">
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
              <p className="market-ws-editing">
                Editing <strong>{editing}</strong>
              </p>
              <CalendarEditor
                key={`${key}:${calendar.version}`}
                initial={calendar.days[key] ?? []}
                override={Boolean(date)}
                pending={save.isPending}
                submit={(windows, inherit) => submitDay(windows, inherit)}
              />
            </div>
            {save.isError && (
              <p role="alert" className="market-banner">
                The calendar could not be saved.
              </p>
            )}
            {save.data && (
              <div role="alert" className="market-banner">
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
                    <div className="market-button-row">
                      <button
                        type="button"
                        className="market-button"
                        disabled={save.isPending}
                        onClick={() =>
                          submitDay(
                            pendingSave.windows,
                            pendingSave.inherit,
                            true,
                          )
                        }
                      >
                        Save and keep these appointments
                      </button>
                      <button
                        type="button"
                        className="market-button-quiet"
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
              <p role="status" className="market-banner market-banner-ok">
                Calendar saved.
              </p>
            )}
            <ProviderCalendarImport
              slug={provider}
              version={calendar.version}
            />
          </WorkspaceSection>
          <ProviderCoverage slug={provider} editable={canEditListings} />
          {role === 'owner' && <ProviderProcessorAccount slug={provider} />}
        </div>
      </div>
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
      className="market-ws-windows"
      onSubmit={(event) => {
        event.preventDefault()
        submit(
          windows.map(([a, b]) => [minutes(a), minutes(b)]),
          false,
        )
      }}
    >
      {windows.length === 0 && (
        <p className="market-hint">Closed. Add hours to accept bookings.</p>
      )}
      {windows.map(([start, end], index) => (
        <div className="market-ws-window" key={index}>
          <label>
            Start
            <input
              required
              type="text"
              inputMode="numeric"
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
          <span aria-hidden="true">–</span>
          <label>
            End
            <input
              required
              type="text"
              inputMode="numeric"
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
            className="market-icon-button"
            onClick={() => setWindows(windows.filter((_, i) => i !== index))}
          >
            <X size={16} aria-hidden="true" />
            <span className="sr-only">Remove window</span>
          </button>
        </div>
      ))}
      <div className="market-button-row">
        <button
          type="button"
          className="market-button-quiet"
          onClick={() => setWindows([...windows, ['09:00', '17:00']])}
        >
          <Plus size={16} aria-hidden="true" />
          Add hours
        </button>
        {override && (
          <button
            type="button"
            className="market-button-quiet"
            disabled={pending}
            onClick={() => submit([], true)}
          >
            Use weekly hours
          </button>
        )}
        <button className="market-button" disabled={pending}>
          {windows.length ? 'Save hours' : 'Save as closed'}
        </button>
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
  const money = listing
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: listing.price_cents % 100 ? 2 : 0,
      }).format(listing.price_cents / 100)
    : ''
  return (
    <details
      className={`market-listing-editor market-ws-listing${listing ? '' : 'market-ws-new'}`}
    >
      {listing ? (
        <summary>
          <span className="market-ws-listing-title">
            <strong>{listing.title}</strong>
            <span className="sr-only"> · </span>
            <span
              className="market-status"
              data-status={listing.published ? 'confirmed' : 'draft'}
            >
              {listing.published ? 'Published' : 'Draft or paused'}
            </span>
          </span>
          <span className="market-ws-listing-meta">
            {money} · {listing.duration_minutes} min
            {listing.offers_in_home ? ' · In-home quotes' : ''}
          </span>
        </summary>
      ) : (
        <summary>
          <span className="market-ws-listing-title">
            <Plus size={16} aria-hidden="true" />
            <strong>Create a service draft</strong>
          </span>
        </summary>
      )}
      <form
        className="market-form market-ws-listing-form"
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
        {listing && (
          <Link
            className="market-button-quiet market-ws-preview"
            to="/services/workspace/$provider/preview/$listing"
            params={{ provider, listing: listing.slug }}
          >
            <ExternalLink size={15} aria-hidden="true" />
            Preview the customer view
          </Link>
        )}
        <fieldset>
          <legend>Basics</legend>
          <div className="market-form-row">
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
          </div>
          <label>
            Description
            <textarea
              required
              rows={3}
              name="description"
              defaultValue={listing?.description}
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Scope</legend>
          <div className="market-form-row">
            <label>
              Included work (one item per line)
              <textarea
                required
                rows={4}
                name="scope"
                defaultValue={listing?.scope}
              />
            </label>
            <label>
              Not included (one item per line, required to publish)
              <textarea
                rows={4}
                name="exclusions"
                defaultValue={listing?.exclusions}
              />
            </label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Price and timing</legend>
          <div className="market-form-row market-form-row-4">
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
          <p className="market-hint">
            Minutes before and after keep a gap between bookings. In-home
            appointments reserve at least 15 minutes on each side for travel.
          </p>
        </fieldset>
        <fieldset>
          <legend>Cancellation</legend>
          <div className="market-form-row">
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
        </fieldset>
        <fieldset>
          <legend>Drop-off and in-home visits</legend>
          <label>
            Drop-off instructions (shared once confirmed)
            <textarea
              name="dropoff_instructions"
              rows={2}
              maxLength={2000}
              defaultValue={listing?.dropoff_instructions}
            />
          </label>
          <label className="market-check">
            <input
              type="checkbox"
              name="offers_in_home"
              defaultChecked={listing?.offers_in_home}
            />
            Accept in-home quotes
          </label>
          <label>
            Arrival instructions for in-home visits (shared once confirmed)
            <textarea
              name="arrival_instructions"
              rows={2}
              maxLength={2000}
              defaultValue={listing?.arrival_instructions}
            />
          </label>
        </fieldset>
        {save.isSuccess && (
          <p
            role={save.data ? 'alert' : 'status'}
            className={
              save.data ? 'market-banner' : 'market-banner market-banner-ok'
            }
          >
            {save.data ?? 'Listing saved.'}
          </p>
        )}
        {save.isError && (
          <p role="alert" className="market-banner">
            The listing could not be saved.
          </p>
        )}
        <div className="market-ws-listing-foot">
          {listing && (
            <label className="market-check">
              <input
                name="published"
                type="checkbox"
                defaultChecked={listing?.published}
              />
              Published
            </label>
          )}
          <button className="market-button" disabled={save.isPending}>
            Save listing
          </button>
        </div>
      </form>
    </details>
  )
}
