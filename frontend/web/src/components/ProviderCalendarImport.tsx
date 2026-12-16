import { useMutation, useQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'

const replaceBusyTimes = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      slug: z.string(),
      calendar: z.string().max(131072),
      version: z.number().int().positive(),
    }),
  )
  .handler(async ({ data: { slug, ...body } }) => {
    const api = await sessionClient()
    const result = await api.PUT('/api/provider/{slug}/calendar/import/', {
      params: { path: { slug } },
      body,
    })
    if (!result.data) throw new Error('Could not update imported busy times.')
    return result.data
  })

const syncStatus = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data: slug }) => {
    const result = await (
      await sessionClient()
    ).GET('/api/provider/{slug}/calendar/import/', {
      params: { path: { slug } },
    })
    if (result.response.status === 204) return null
    if (!result.data) throw new Error('Calendar sync status is unavailable.')
    return result.data
  })

const when = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : 'never'

export function ProviderCalendarImport({
  slug,
  version,
}: {
  slug: string
  version: number
}) {
  const router = useRouter()
  const status = useQuery({
    queryKey: ['calendar-sync', slug],
    queryFn: () => syncStatus({ data: slug }),
  })
  const update = useMutation({
    mutationFn: replaceBusyTimes,
    onSuccess: () => Promise.all([router.invalidate(), status.refetch()]),
  })
  return (
    <details className="market-listing-editor">
      <summary>Import calendar busy times</summary>
      <p className="market-hint">
        Upload a new .ics export to replace previously imported busy times.
        Existing appointments stay confirmed.
      </p>
      {status.data && (
        <p
          role={status.data.last_error ? 'alert' : 'status'}
          className={status.data.last_error ? 'market-banner' : 'market-hint'}
        >
          Last {status.data.source === 'feed' ? 'automatic refresh' : 'upload'}:{' '}
          {when(status.data.last_attempt_at)}. Last success:{' '}
          {when(status.data.last_success_at)}. {status.data.busy_count} busy
          times.
          {status.data.last_error && ` ${status.data.last_error}`}
          {status.data.conflicts.length > 0 &&
            ` Overlapping confirmed appointments: ${status.data.conflicts.join(', ')}.`}
        </p>
      )}
      <form
        className="market-form"
        onSubmit={async (event) => {
          event.preventDefault()
          const file = new FormData(event.currentTarget).get('calendar')
          if (file instanceof File && file.size > 0 && file.size <= 131072) {
            update.mutate({
              data: { slug, version, calendar: await file.text() },
            })
          }
        }}
      >
        <label>
          Calendar file (up to 128 KB)
          <input
            required
            name="calendar"
            type="file"
            accept=".ics,text/calendar"
            onChange={(event) => {
              event.currentTarget.setCustomValidity(
                (event.currentTarget.files?.[0]?.size ?? 0) > 131072
                  ? 'Choose a file under 128 KB.'
                  : '',
              )
            }}
          />
        </label>
        <div className="market-button-row">
          <button
            type="button"
            className="market-button-quiet"
            disabled={update.isPending}
            onClick={() =>
              update.mutate({ data: { slug, version, calendar: '' } })
            }
          >
            Clear imported times
          </button>
          <button className="market-button" disabled={update.isPending}>
            Replace busy times
          </button>
        </div>
      </form>
      {update.isError && (
        <p role="alert" className="market-banner">
          Import failed. Check the calendar file and reload the workspace before
          retrying.
        </p>
      )}
      {update.data && (
        <p role="status" className="market-banner market-banner-ok">
          {update.data.busy_count} busy times imported.{' '}
          {update.data.conflicts.length > 0 &&
            `Already confirmed appointments overlap: ${update.data.conflicts.join(', ')}.`}
        </p>
      )}
    </details>
  )
}
