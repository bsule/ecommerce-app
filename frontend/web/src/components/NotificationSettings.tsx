import { useMutation, useQuery } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'

const getSettings = createServerFn().handler(async () => {
  const result = await (
    await sessionClient()
  ).GET('/api/notification-preferences/')
  if (!result.data) throw new Error('Notification settings are unavailable.')
  return result.data
})

const saveSettings = createServerFn({ method: 'POST' })
  .validator(z.object({ email_updates: z.boolean() }))
  .handler(async ({ data }) => {
    const result = await (
      await sessionClient()
    ).PUT('/api/notification-preferences/', { body: data })
    if (!result.data) throw new Error('Notification settings were not saved.')
    return result.data
  })

export function NotificationSettings() {
  const settings = useQuery({
    queryKey: ['notification-settings'],
    queryFn: () => getSettings(),
  })
  const save = useMutation({
    mutationFn: saveSettings,
    onSuccess: () => settings.refetch(),
  })
  if (!settings.data) return null
  return (
    <details className="market-listing-editor">
      <summary>Notification settings</summary>
      <label>
        <input
          type="checkbox"
          checked={settings.data.email_updates}
          disabled={save.isPending}
          onChange={(event) =>
            save.mutate({ data: { email_updates: event.target.checked } })
          }
        />{' '}
        Email me when an appointment changes
      </label>
      <p>Updates always stay in each appointment’s history.</p>
      {save.isError && (
        <p role="alert">Your notification setting could not be saved.</p>
      )}
    </details>
  )
}
