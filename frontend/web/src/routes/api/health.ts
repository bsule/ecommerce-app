import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/health')({
  server: { handlers: { GET: healthResponse } },
})

export function healthResponse() {
  return Response.json({ status: 'ok' })
}
