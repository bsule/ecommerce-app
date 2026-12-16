# Localstead marketplace runbook

This runbook covers running the Localstead services marketplace locally: setup from
an empty database, demo roles, the staff review flow, background jobs, payments,
reports, the homepage switch and troubleshooting. Hosting is out of scope. Every
command below runs from the repository root unless it says otherwise.

## 1. Fresh setup

```sh
make db-setup                      # PostgreSQL 17 in Docker, migrations, retail seed
export DATABASE_URL=postgres://ecom:ecom@127.0.0.1:5432/ecom
make marketplace-demo              # migrations, three workshops, one account per role
make dev                           # Django on :8000, storefront on :3000
```

SQLite also works when `DATABASE_URL` is unset. Booking concurrency guarantees
(exclusion constraints and the race tests) need PostgreSQL. Use PostgreSQL for
any rehearsal.

`make marketplace-demo` is safe to repeat. It never resets passwords or removes data.
Demo accounts are only created when `DJANGO_DEBUG` is true, which is the default.

## 2. Demo roles

Every demo account uses the password `Localstead-demo-2026!`. Pass
`--demo-password` to `seed_services` to choose another one for new accounts.

| Account | Role | What to try |
| --- | --- | --- |
| `demo-customer` | Customer | Search ZIP `94110`, book, pay in the sandbox, review, post a job |
| `demo-owner` | Spoke House owner | Listings, hours, team, coverage, payouts, Stripe test account |
| `demo-manager` | Spoke House manager | Listings and quotes. No team or finance changes |
| `demo-scheduler` | Spoke House scheduler | Hours and appointment requests. No listings |
| `demo-support` | Marketplace support (staff) | Read every staff queue. Cannot act |
| `demo-operations` | Marketplace operations (staff) | Approve providers, moderate, refund, pay out |

Two Django groups grant staff access: **Marketplace support** has
`view_marketplace_operations`, and **Marketplace operations** also has
`manage_marketplace_operations`. Add other accounts to these groups in Django admin.
A Django superuser has both permissions.

## 3. End-to-end rehearsal

1. **Apply.** Sign up at `/services/signup?redirect=/services/apply`. Save a
   draft, then submit.
2. **Review.** As `demo-operations`, open `/services/staff`. Return the
   application with a reason, revise it as the applicant, then approve it.
   Approval creates the provider, coverage and owner membership in one
   transaction.
3. **Publish.** In the new workspace, set weekly hours and create a draft
   listing. Preview it, then publish. Publishing lists anything missing, such as
   exclusions, hours or coverage.
4. **Book.** In another browser profile, search one of the provider's ZIPs.
   Choose a time and sign up when prompted. The time and notes are kept.
5. **Run the appointment.** The provider confirms it. After the end time, the
   provider marks it complete. The customer can then review it, and the review
   shows as verified on the listing.
6. **Quote and pay.** Post a job at `/services/jobs` with an in-home address.
   As `demo-owner`, send an offer. As the customer, accept it and pay in the
   sandbox.
7. **Refund, pay out, reconcile.** As `demo-operations`, refund part of the
   payment in the payments queue (a reason is required). After completion,
   record the payout. Then run the reconciliation command in section 5.

Browser tests run this journey automatically from a clean database in Chromium
and WebKit, at desktop and phone widths. Run them with `make e2e`.

## 4. Background worker

```sh
uv run --project backend python backend/manage.py run_service_jobs --interval 30
# optional: refresh provider busy times from <provider-slug>.ics files
uv run --project backend python backend/manage.py run_service_jobs --interval 30 \
  --calendar-directory /path/to/calendar-exports
```

Each cycle does three things:

- Expires requests that are past their response deadline.
- Delivers queued appointment emails. The console backend prints them locally.
- Refreshes calendar files, if a directory is given.

Each cycle writes a heartbeat.

- **Retries.** A failed email is retried after 2, 4, 8 … minutes, capped at one
  hour. After 8 attempts it is marked `failed`. People who turned email off
  under **My appointments → Notification settings** are marked `skipped`.
- **Delivery status.** Each update in an appointment's history shows the email
  status for the person viewing it.
- **Health.** `GET /api/health/` stays `200` while the database is reachable and
  reports `worker` as `ok`, `stale`, `failing` or `missing`. The staff page shows
  the same state, plus waiting and undeliverable email counts.
  `uv run --project backend python backend/manage.py service_worker_status`
  exits non-zero unless the worker is healthy. `SERVICE_WORKER_STALE_MINUTES`
  (default 10) sets the stale threshold.
- **Logs.** Worker and calendar loggers (`services.worker`, `services.calendar`)
  record identifiers and exception types only, never addresses, notes or email
  bodies. `SERVICE_LOG_LEVEL` sets the level.

## 5. Payments

The sandbox payment is the default. It moves no money and keeps a journal of
charges, refunds, fees and payouts. For Stripe test mode, set
`SERVICE_STRIPE_TEST_KEY` and `SERVICE_STRIPE_WEBHOOK_SECRET` in `backend/.env`.
Then forward checkout, refund and transfer webhooks to
`/api/services/stripe-webhook/` with the Stripe CLI.

- **Platform fee.** `SERVICE_PLATFORM_FEE_BPS` (default `1000`, 10%) is taken
  from the amount still held at payout and recorded as a `fee` entry.
- **Refunds.** Only Marketplace operations staff can refund, and a reason is
  required. Refunds are capped at the amount still held and are idempotent per
  attempt key. A booking cancelled or declined while money is held appears as
  "refund due", with a suggested full refund.
- **Webhooks.** Each processor event is stored once, so redeliveries are ignored.
  Expired or failed checkouts record a `charge_failure` that the customer sees,
  and retrying clears it. Transfer reversals mark the payout `reversed`.
- **Reconciliation.**
  `uv run --project backend python backend/manage.py reconcile_service_payments`
  exits non-zero and lists each payment whose journal disagrees with its booking,
  refunds or payout state. The staff payments queue shows the same problems per
  payment, or "Journal reconciled".

## 6. Reports

```sh
uv run --project backend python backend/manage.py service_pilot_report --days 30
```

The report covers searches with availability, request-to-confirmation
conversion, time to confirmation, completed work and cancellation reasons. Search
counts are API queries, not unique people. The report stores no notes.

## 7. Homepage switch and rollback

Set `SERVICES_HOME=true` in the storefront environment and restart it. `/` then
redirects to `/services`, and `/?shop=true` keeps the electronics store reachable.

To roll back, remove the variable and restart. Appointments, payments, reviews
and provider access live in Django and are not touched. Every marketplace URL
keeps working in both modes, and the browser suite checks both.

Database rollback: the marketplace migrations only add tables and columns. To
undo a release, deploy the previous code without reversing migrations. The extra
columns are ignored, and no appointment or payment history is lost.

## 8. Product defaults

These defaults were chosen during implementation. Change them before a real
pilot.

| Setting | Default | Where |
| --- | --- | --- |
| Platform fee | 10% at payout | `SERVICE_PLATFORM_FEE_BPS` |
| Free cancellation, drop-off | 12 hours before start | Listing editor, snapshotted per booking |
| Free cancellation, in-home | 24 hours before start | Listing editor, snapshotted per booking |
| Provider response window | 24 hours, or the start time if sooner | `services.booking_views` |
| Suggested refund after cancel or decline | Full amount still held | `services.fees.suggested_refund` |
| In-home travel buffer | 15 minutes minimum each side | Listing `travel_minutes` |
| Email attempts | 8, with exponential backoff | `BookingNotification.MAX_ATTEMPTS` |
| Write and search rate limits | 60/min writes, 300/min searches | `SERVICE_WRITE_THROTTLE_RATE`, `SERVICE_SEARCH_THROTTLE_RATE` |

## 9. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| 409 `stale_version` | Someone else saved the listing, calendar or booking first. Reload and redo the change. |
| 409 `slot_unavailable` | The time was taken. The booking page keeps the notes and offers other times. |
| 409 `affects_appointments` | New hours, a staff calendar change or removing a team member would strand confirmed appointments. The response lists them. Save again with "keep these appointments" or reschedule them first. Removed members' appointments move to the shared workshop calendar. |
| 409 `invalid_state` | The action no longer applies, for example cancelling after the cutoff. The appointment card only shows allowed actions. |
| 409 `idempotency_conflict` | An action key was reused with different details. Retry from the page, which creates a new key. |
| Staff page says the worker is `missing` or `stale` | Start `run_service_jobs --interval 30` with the same `DATABASE_URL` as the API. |
| Emails show "could not be delivered" | Check the worker console for `services.worker` warnings. Failed rows stay in `BookingNotification` for inspection in admin. |
| Calendar sync shows an error | The file was unreadable, too large or not iCalendar. The previous busy times are kept. Replace the file and wait for the next cycle. |
| `reconcile_service_payments` fails | Open the staff payments queue (`show=all`). Each listed problem names the mismatch. Correct it from the processor dashboard (Stripe test mode) or with a reasoned staff refund. |
| A user forgot their password | `/services/forgot-password` emails a single-use link. The response never reveals whether an account exists. |
| A completion was recorded by mistake | Marketplace operations can reverse the completion from the bookings queue. The reversal is audited and the review is withdrawn from public view. |
