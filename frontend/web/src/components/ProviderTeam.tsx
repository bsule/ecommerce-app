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
