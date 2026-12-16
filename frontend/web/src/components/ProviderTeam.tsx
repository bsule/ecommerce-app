import type { components } from '@/lib/api/schema.gen'
import { useMutation, useQuery } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { sessionClient } from '@/server/session.server'

const getTeam = createServerFn()
  .validator(z.string().min(1))
  .handler(async ({ data: slug }) => {
    const result = await (
      await sessionClient()
    ).GET('/api/provider/{slug}/team/', { params: { path: { slug } } })
    if (result.response.status === 404) return null
    if (!result.data) throw new Error('Team members could not be loaded.')
    return result.data
  })

const changeTeam = createServerFn({ method: 'POST' })
  .validator(
    z.discriminatedUnion('action', [
      z.object({
        action: z.literal('save'),
        slug: z.string(),
        username: z.string().trim().min(1).max(150),
        role: z.enum(['manager', 'scheduler']),
      }),
      z.object({
        action: z.literal('remove'),
        slug: z.string(),
        id: z.number().int(),
      }),
    ]),
  )
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result =
      data.action === 'remove'
        ? await api.DELETE('/api/provider/{slug}/team/{id}/', {
            params: { path: { slug: data.slug, id: data.id } },
          })
        : await api.PUT('/api/provider/{slug}/team/', {
            params: { path: { slug: data.slug } },
            body: { username: data.username, role: data.role },
          })
    if (!result.response.ok)
      throw new Error('The team change could not be saved.')
  })

export function ProviderTeam({ slug }: { slug: string }) {
  const team = useQuery({
    queryKey: ['provider-team', slug],
    queryFn: () => getTeam({ data: slug }),
  })
  const change = useMutation({
    mutationFn: changeTeam,
    onSuccess: () => team.refetch(),
  })
  if (team.isError) return <p role="alert">Team members could not be loaded.</p>
  if (!team.data) return null
  return (
    <section className="market-card">
      <h2>Team access</h2>
      <p>
        Managers edit listings and send quotes. Schedulers manage hours and
        appointments.
      </p>
      {team.data.map((member) => (
        <div className="market-actions" key={member.id}>
          <span>
            {member.username} · {member.role}
          </span>
          {member.role !== 'owner' && (
            <button
              type="button"
              disabled={change.isPending}
              onClick={() =>
                change.mutate({
                  data: { action: 'remove', slug, id: member.id },
                })
              }
            >
              Remove access
            </button>
          )}
        </div>
      ))}
      {team.data.map((member) => (
        <StaffHours
          key={member.id}
          slug={slug}
          member={member}
          refresh={() => team.refetch()}
        />
      ))}
      <form
        className="market-actions"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          change.mutate({
            data: {
              action: 'save',
              slug,
              username: String(form.get('username')),
              role: form.get('role') === 'manager' ? 'manager' : 'scheduler',
            },
          })
        }}
      >
        <label>
          Existing username
          <input required name="username" maxLength={150} />
        </label>
        <label>
          Role
          <select name="role">
            <option value="scheduler">Scheduler</option>
            <option value="manager">Manager</option>
          </select>
        </label>
        <button className="market-button" disabled={change.isPending}>
          Save access
        </button>
      </form>
      {change.isError && (
        <p role="alert">
          Couldn’t save team access. Check the username and try again.
        </p>
      )}
    </section>
  )
}

const saveStaffHours = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      slug: z.string(),
      id: z.number().int(),
      version: z.number().int(),
      key: z.string(),
      enabled: z.boolean(),
      inherit: z.boolean(),
      windows: z.array(z.array(z.number())),
    }),
  )
  .handler(async ({ data: { slug, id, ...body } }) => {
    const result = await (
      await sessionClient()
    ).PUT('/api/provider/{slug}/team/{id}/calendar/', {
      params: { path: { slug, id } },
      body: { ...body, keep_affected: false },
    })
    if (!result.data) throw new Error('Staff hours could not be saved.')
  })

function StaffHours({
  slug,
  member,
  refresh,
}: {
  slug: string
  member: components['schemas']['TeamMember']
  refresh: () => Promise<unknown>
}) {
  const save = useMutation({ mutationFn: saveStaffHours, onSuccess: refresh })
  return (
    <details className="market-listing-editor">
      <summary>{member.username}’s calendar</summary>
      <ul>
        {Object.entries(member.calendar?.windows ?? {}).map(
          ([day, windows]) => (
            <li key={day}>
              {weekdays[Number(day)] ?? day}:{' '}
              {windows.length
                ? windows
                    .map(
                      ([start = 0, end = 0]) =>
                        `${formatClock(start)}–${formatClock(end)}`,
                    )
                    .join(', ')
                : 'Closed'}
            </li>
          ),
        )}
      </ul>
      <form
        className="market-book-panel"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          const mode = form.get('mode')
          const minutes = (name: string) =>
            String(form.get(name))
              .split(':')
              .reduce((total, part) => total * 60 + Number(part), 0)
          save.mutate({
            data: {
              slug,
              id: member.id,
              version: member.calendar_version,
              key: String(form.get('date') || form.get('day')),
              enabled: form.has('enabled'),
              inherit: mode === 'inherit',
              windows:
                mode === 'hours' ? [[minutes('start'), minutes('end')]] : [],
            },
          })
        }}
      >
        <label>
          Accept appointments
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={member.calendar?.enabled ?? true}
          />
        </label>
        <label>
          Weekly day
          <select name="day">
            {weekdays.map((day, index) => (
              <option key={day} value={index}>
                {day}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date override (optional)
          <input type="date" name="date" />
        </label>
        <label>
          Availability
          <select name="mode" defaultValue="inherit">
            <option value="inherit">Use workshop hours</option>
            <option value="closed">Closed</option>
            <option value="hours">Set hours</option>
          </select>
        </label>
        <label>
          Start
          <input type="time" name="start" required defaultValue="09:00" />
        </label>
        <label>
          End
          <input type="time" name="end" required defaultValue="17:00" />
        </label>
        <button className="market-button" disabled={save.isPending}>
          Save staff hours
        </button>
        {save.isError && (
          <p role="alert">
            Couldn’t save staff hours. Check the time range or reload for the
            latest calendar.
          </p>
        )}
        {save.isSuccess && <p role="status">Staff hours saved.</p>}
      </form>
    </details>
  )
}

const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]
const formatClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
