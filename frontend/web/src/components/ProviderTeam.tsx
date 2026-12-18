import type { components } from '@/lib/api/schema.gen'
import { useMutation, useQuery } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { useState } from 'react'
import { sessionClient } from '@/server/session.server'
import { WorkspaceSection } from '@/components/MarketplacePage'
import { errorMessage } from '@/lib/api/errors'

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
        keep_appointments: z.boolean(),
      }),
    ]),
  )
  .handler(async ({ data }) => {
    const api = await sessionClient()
    const result =
      data.action === 'remove'
        ? await api.DELETE('/api/provider/{slug}/team/{id}/', {
            params: {
              path: { slug: data.slug, id: data.id },
              query: data.keep_appointments ? { keep_appointments: true } : {},
            },
          })
        : await api.PUT('/api/provider/{slug}/team/', {
            params: { path: { slug: data.slug } },
            body: { username: data.username, role: data.role },
          })
    if (result.response.status === 409 && data.action === 'remove')
      return {
        affected: errorMessage(
          result.error,
          'This person has upcoming appointments.',
        ),
      }
    if (!result.response.ok)
      throw new Error('The team change could not be saved.')
    return { affected: null }
  })

export function ProviderTeam({ slug }: { slug: string }) {
  const team = useQuery({
    queryKey: ['provider-team', slug],
    queryFn: () => getTeam({ data: slug }),
  })
  const [removing, setRemoving] = useState<{
    id: number
    message: string
  } | null>(null)
  const change = useMutation({
    mutationFn: changeTeam,
    onSuccess: (result, variables) => {
      if (result.affected && variables.data.action === 'remove')
        setRemoving({ id: variables.data.id, message: result.affected })
      else setRemoving(null)
      return team.refetch()
    },
  })
  if (team.isError) return <p role="alert">Team members could not be loaded.</p>
  if (!team.data) return null
  return (
    <WorkspaceSection
      id="team"
      title="Team access"
      count={team.data.length}
      intro="Managers edit listings and send quotes. Schedulers manage hours and appointments."
    >
      <ul className="market-ws-team">
        {team.data.map((member) => (
          <li key={member.id}>
            <span className="market-avatar" aria-hidden="true">
              {member.username.slice(0, 1).toUpperCase()}
            </span>
            <span className="market-ws-member">
              <strong>{member.username}</strong>
              <span className="sr-only"> · </span>
              <span className="market-role">{member.role}</span>
            </span>
            {member.role !== 'owner' && (
              <button
                type="button"
                className="market-button-quiet"
                disabled={change.isPending}
                onClick={() =>
                  change.mutate({
                    data: {
                      action: 'remove',
                      slug,
                      id: member.id,
                      keep_appointments: false,
                    },
                  })
                }
              >
                Remove access
              </button>
            )}
            {removing?.id === member.id && (
              <div role="alert" className="market-banner market-ws-remove">
                <p>{removing.message}</p>
                <div className="market-button-row">
                  <button
                    type="button"
                    className="market-button"
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({
                        data: {
                          action: 'remove',
                          slug,
                          id: member.id,
                          keep_appointments: true,
                        },
                      })
                    }
                  >
                    Remove and keep appointments
                  </button>
                  <button
                    type="button"
                    className="market-button-quiet"
                    onClick={() => setRemoving(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <h3 className="market-ws-subhead">Staff hours</h3>
      {team.data.map((member) => (
        <StaffHours
          key={member.id}
          slug={slug}
          member={member}
          refresh={() => team.refetch()}
        />
      ))}
      <h3 className="market-ws-subhead">Add someone</h3>
      <form
        className="market-form market-ws-invite"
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
        <div className="market-ws-invite-row">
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
        </div>
      </form>
      {change.isError && (
        <p role="alert" className="market-banner">
          Couldn’t save team access. Check the username and try again.
        </p>
      )}
    </WorkspaceSection>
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
      keep_affected: z.boolean(),
    }),
  )
  .handler(async ({ data: { slug, id, ...body } }) => {
    const result = await (
      await sessionClient()
    ).PUT('/api/provider/{slug}/team/{id}/calendar/', {
      params: { path: { slug, id } },
      body,
    })
    if (result.response.status === 409) {
      const problem: unknown = result.error
      const code =
        problem && typeof problem === 'object' && 'code' in problem
          ? String(problem.code)
          : ''
      return {
        affected:
          code === 'affects_appointments'
            ? errorMessage(problem, 'Appointments fall outside these hours.')
            : null,
        stale: code !== 'affects_appointments',
      }
    }
    if (!result.data) throw new Error('Staff hours could not be saved.')
    return { affected: null, stale: false }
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
  const save = useMutation({
    mutationFn: saveStaffHours,
    onSuccess: (result) => {
      if (!result.affected && !result.stale) return refresh()
    },
  })
  const pending = save.data?.affected ? save.variables?.data : undefined
  return (
    <details className="market-listing-editor">
      <summary>{member.username}’s calendar</summary>
      <ul className="market-ws-staff-week">
        {Object.entries(member.calendar?.windows ?? {}).map(
          ([day, windows]) => (
            <li key={day}>
              <strong>{weekdays[Number(day)] ?? day}</strong>{' '}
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
        className="market-form"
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
              keep_affected: false,
            },
          })
        }}
      >
        <label className="market-check">
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={member.calendar?.enabled ?? true}
          />
          Accept appointments
        </label>
        <div className="market-form-row">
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
        </div>
        <div className="market-form-row market-form-row-3">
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
        </div>
        {save.isError && (
          <p role="alert" className="market-banner">
            Couldn’t save staff hours. Check the time range or reload for the
            latest calendar.
          </p>
        )}
        {save.data?.stale && (
          <p role="alert" className="market-banner">
            The calendar changed since this page loaded. Reload and try again.
          </p>
        )}
        {pending && (
          <div role="alert" className="market-banner">
            <p>{save.data?.affected}</p>
            <button
              type="button"
              className="market-button"
              disabled={save.isPending}
              onClick={() =>
                save.mutate({ data: { ...pending, keep_affected: true } })
              }
            >
              Save and keep these appointments
            </button>
          </div>
        )}
        {save.isSuccess && !save.data.affected && !save.data.stale && (
          <p role="status" className="market-banner market-banner-ok">
            Staff hours saved.
          </p>
        )}
        <div className="market-button-row">
          <button className="market-button" disabled={save.isPending}>
            Save staff hours
          </button>
        </div>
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
