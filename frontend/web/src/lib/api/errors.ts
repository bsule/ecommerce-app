import { z } from 'zod'

const errorEnvelope = z.object({
  code: z.string().optional(),
  message: z.string().optional(),
  fields: z.record(z.string(), z.array(z.string())).optional(),
  details: z.record(z.string(), z.unknown()).optional(),
})

export class StoreApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string[]>,
  ) {
    super(message)
    this.name = 'StoreApiError'
  }
}

export function apiError(response: Response, body: unknown, fallback: string) {
  const result = errorEnvelope.safeParse(body)
  const envelope = result.success ? result.data : undefined
  const fieldMessage = Object.values(envelope?.fields ?? {}).flat()[0]
  return new StoreApiError(
    response.status,
    envelope?.code ?? 'request_failed',
    fieldMessage ?? envelope?.message ?? fallback,
    envelope?.fields,
  )
}

export function errorMessage(body: unknown, fallback: string) {
  const result = errorEnvelope.safeParse(body)
  if (!result.success) return fallback
  return (
    Object.values(result.data.fields ?? {}).flat()[0] ??
    result.data.message ??
    fallback
  )
}
