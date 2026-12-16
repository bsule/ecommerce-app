import { createFileRoute } from '@tanstack/react-router'
import { sessionClient } from '@/server/session.server'

export const Route = createFileRoute('/services/workspace/$provider/calendar')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const api = await sessionClient()
        const { response, data } = await api.GET(
          '/api/provider/{slug}/calendar/export/',
          {
            params: { path: { slug: params.provider } },
            parseAs: 'text',
          },
        )
        if (!response.ok || typeof data !== 'string') {
          return new Response('Calendar unavailable.', {
            status: response.status,
          })
        }
        return new Response(data, {
          headers: {
            'content-type': 'text/calendar; charset=utf-8',
            'content-disposition':
              'attachment; filename="localstead-appointments.ics"',
            'cache-control': 'private, no-store',
          },
        })
      },
    },
  },
})
