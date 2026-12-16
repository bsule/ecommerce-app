import { useMutation } from '@tanstack/react-query'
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

export function ProviderCalendarImport({
  slug,
  version,
}: {
  slug: string
  version: number
}) {
  const router = useRouter()
  const update = useMutation({
    mutationFn: replaceBusyTimes,
    onSuccess: () => router.invalidate(),
  })
  return (
    <details className="market-listing-editor">
      <summary>Import calendar busy times</summary>
      <p>
        Upload a new .ics export to replace previously imported busy times.
        Existing appointments stay confirmed.
      </p>
      <form
        className="market-actions"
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
        <button className="market-button" disabled={update.isPending}>
          Replace busy times
        </button>
        <button
          type="button"
          disabled={update.isPending}
          onClick={() =>
            update.mutate({ data: { slug, version, calendar: '' } })
          }
        >
          Clear imported times
        </button>
      </form>
      {update.isError && (
        <p role="alert">
          Import failed. Check the calendar file and reload the workspace before
          retrying.
        </p>
      )}
      {update.data && (
        <p role="status">
          {update.data.busy_count} busy times imported.{' '}
          {update.data.conflicts.length > 0 &&
            `Already confirmed appointments overlap: ${update.data.conflicts.join(', ')}.`}
        </p>
      )}
    </details>
  )
}
