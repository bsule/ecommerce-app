import { useMutation, useQuery } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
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
  const on = settings.data.email_updates
  return (
    <section className="market-side-card" aria-labelledby="notify-heading">
      <span className="market-side-icon" aria-hidden="true">
        <Bell size={18} />
      </span>
      <h2 id="notify-heading">Notifications</h2>
      <div className="market-switch-row">
        <span id="notify-label">Email me when an appointment changes</span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="notify-label"
          className="market-switch"
          disabled={save.isPending}
          onClick={() => save.mutate({ data: { email_updates: !on } })}
        >
          <span />
        </button>
      </div>
      <p>Updates always stay in each appointment’s history.</p>
      {save.isError && (
        <p role="alert">Your notification setting could not be saved.</p>
      )}
    </section>
  )
}
