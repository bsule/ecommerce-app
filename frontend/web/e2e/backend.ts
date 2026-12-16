import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const web = fileURLToPath(new URL('..', import.meta.url))
const backend = fileURLToPath(new URL('../../../backend', import.meta.url))

/** Run a Django management command against the Playwright test database. */
export function manage(...args: string[]) {
  const database = readFileSync(`${web}.e2e-database`, 'utf8').trim()
  return execFileSync(
    'uv',
    ['run', '--project', backend, 'python', 'manage.py', ...args],
    {
      cwd: backend,
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: database, DJANGO_DEBUG: 'true' },
    },
  )
}

/**
 * Move a confirmed appointment into the past so it can be completed. The
 * clock cannot be frozen across the browser, Node and Django processes, so the
 * test shifts the stored times instead. Parallel browsers pass different
 * ``hoursAgo`` values so their appointments never overlap on one calendar.
 */
export function finishAppointment(customer: string, hoursAgo: number) {
  manage(
    'shell',
    '-c',
    [
      'from datetime import timedelta',
      'from django.utils import timezone',
      'from services.models import Booking',
      `booking = Booking.objects.get(customer__username=${JSON.stringify(customer)}, status="confirmed")`,
      `shift = booking.end - timezone.now() + timedelta(hours=${hoursAgo})`,
      'Booking.objects.filter(pk=booking.pk).update(start=booking.start - shift, end=booking.end - shift, occupied_start=booking.occupied_start - shift, occupied_end=booking.occupied_end - shift)',
    ].join('\n'),
  )
}
