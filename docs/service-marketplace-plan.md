# Local services marketplace implementation plan

## Product and release scope

A customer searches for a job and enters a ZIP code. They see local services with clear inclusions, price, appointment duration, and available times. A provider publishes those services, marks when they can work in a calendar, and manages incoming requests. Staff approve listings and handle exceptions.

Use one account system. A person can book services and also become a provider. Customer booking history stays under Account. Approved provider members get a separate Provider workspace with Listings, Calendar, and Requests. Staff use Django admin initially. The server checks membership on every provider action.

| Release | Customer experience | Provider experience |
| --- | --- | --- |
| Pilot | Find a service, pick a time, request it, respond to an alternate time, cancel, and see the result | Publish approved packages, set weekly hours and exceptions, confirm or decline, propose another time, complete the appointment |
| Expansion | Post a job for offers, review completed work, rebook, optionally pay online | Respond with quotes, manage repeat customers, optionally receive payouts |
| Later | In-home jobs, recurring appointments and richer search | Staff calendars, travel time, external calendar sync, multiple simultaneous jobs |

Pilot assumption: recruit a few providers in one area, with bike cleaning as the first drop-off category. Seed a fictional pilot catalog locally. Bike cleaning validates the model without requiring customer home addresses or travel scheduling. House cleaning can follow with scope questions and a service address. Availability, listings, and categories must be data driven so the pilot does not lock the app to bikes. Take payment through the provider in the pilot. Do not charge customers or hold payment details in the booking form.

## Customer experience

- **Discovery.** On the service homepage, enter a job or pick a category and enter a five-digit ZIP. Keep filters in the URL. Search published listings from approved providers covering that ZIP, with optional category, price, and requested date. Default sort is relevance with a stable tie-breaker. Show operating mode, approximate location, price, duration, and earliest bookable time when known. Distinguish no coverage from no matches and no available time. Let the customer change ZIP or dates in place.
- **Service detail.** Show inclusions, exclusions, cancellation rules, provider identity, drop-off instructions, price, duration, and timezone. Display a calendar with disabled unavailable dates and a list of selectable starts for the active date. Date navigation must also work by keyboard and with a screen reader. Preserve the selected date when reloading availability. Always label the provider's local timezone.
- **Request.** Browsing stays public. Sign in before submission and preserve the selected service and time through the redirect. Show the price, scope, and appointment time before confirmation. Collect only contact details and optional job notes needed for the service. Distinguish requested from confirmed in every screen and notification. If the start is stale, show fresh options without losing notes.
- **My bookings.** Show upcoming, pending and past requests with the same status language as the provider view. Show who needs to act, the response deadline, the next steps, and the cancellation policy. Give customers a way to accept or decline an alternate time. Display confirmed instructions only to the booking parties and staff.
- **Empty and loading states.** Preserve calendar and results geometry while loading. Announce results and errors with live regions. Keep input values on retry. Expose loading and failure states independently of zero results.

## Provider and staff experience

- **Onboarding.** Collect display name, contact channel, operating timezone, drop-off instructions, ZIP coverage, and listing details. Staff can approve, pause, or reject a provider application with a reason. Approved providers can maintain their own listings. Pause a listing or provider to stop new requests while preserving existing appointments and history.
- **Listings.** Manage a draft or published service with title, description, inclusions, exclusions, fixed price, currency, duration, before/after buffer, minimum notice, booking horizon, and a schedule reference. Existing customers keep the terms agreed when their request was submitted. Material price or scope changes require a new request or explicit acceptance in a later release.
- **Availability calendar.** Show a week view and a mobile agenda with separate visual states for recurring hours, exceptions, requested appointments, and confirmed appointments. Providers can add an availability window by selecting a date and typing start and end times. Dragging is a shortcut for the same edit. Ask whether a change repeats weekly or applies once. Offer a day-off action and an editable list of weekly hours. Show the provider timezone beside the calendar, and offer a preview of the times customers can see.
- **Exceptions.** A date override replaces the default windows for that date. An empty override closes the day. A one-off opening on a normally closed day is an override with hours. A provider can block a portion of a day by splitting its replacement windows. Keep appointment occupancy separate from working hours. Confirmed appointments survive a schedule edit. Show affected appointments and make cancellation or rescheduling explicit.
- **Requests.** Provide a queue ordered by response deadline with customer notes, service snapshot, time, and permitted actions. Providers can confirm, decline, or propose another start. Booking detail includes history. Staff can inspect booking state and record a reason when resolving an exception. Staff intervention uses the same transition and capacity rules.

## Domain and persistence

Use a new Django app under `backend/services/`. Keep existing accounts, session behavior, retail models and database records. Reuse the TanStack shell, theme, and form primitives. Public and authenticated traffic follows the existing Django server-function boundary. Persist dates and prices in PostgreSQL for the pilot.

| Record | Required fields and rules |
| --- | --- |
| Provider and membership | Public name and slug, IANA timezone, approval status, owner/member role, public drop-off location. Internal contact details stay separate. |
| Coverage | Provider plus normalized ZIP string. Preserve leading zeros. Unique ZIP per provider. |
| Service listing | Provider, category, slug, publication state, title, scope, duration, buffers, notice, horizon, currency, integer minor-unit price. Scope and price are snapshotted on booking. |
| Schedule and weekly window | Capacity resource, weekday and local start/end. Pilot resources represent one provider calendar shared across all their services. Multiple windows per day are allowed. |
| Date override | Schedule and local calendar date, uniquely paired, with zero or more replacement windows. Save a day and all its windows atomically. |
| Booking | Customer, provider, service, resource, booking status, start/end in UTC, occupied start/end including buffers, timezone and service snapshot, deadline, version, timestamps. |
| Alternate proposal | Booking, proposed start/end and occupied interval, deadline, resolution, author. Retain prior proposals in history. |
| Booking event | Booking, actor, action, timestamp, version and reason when required. Append in the transaction that changes state. |
| Notification event | Booking event, recipient, channel, delivery attempts and status. Unique recipient/channel per event for safe retries. |

Index published discovery by category and coverage. Index bookings by customer, provider, resource, status and start time as appropriate to query plans. Expose stable public identifiers. Use version checks on provider calendar writes and booking actions. Decide exact field lengths, response limits and index design in the contract review before parallel implementation.

## Availability engine and concurrency

1. Providers edit **local wall-clock hours** in their IANA timezone. Each day uses its override if present, otherwise the weekly template. Windows must have a positive duration and no overlap. Split overnight availability into separate days for the pilot. For daylight saving gaps, offer only valid instants. A repeated wall-clock time is two distinct starts with explicit UTC offsets. Test local recurrence across both transitions.
2. Generate candidate starts on a 15-minute local grid within the requested date range. Pilot defaults are two hours of minimum notice and a 60-day horizon, adjustable per service. Treat ranges as half-open intervals. Only offer a start when the entire appointment and its buffers fit in an open window and do not intersect reserved time. Use actual elapsed minutes for duration. Limit public responses to 31 local dates per request.
3. Return UTC ISO timestamps with the IANA timezone. Clients submit the exact start returned by the API. Recompute the duration and end on the server. Do not persist generated slots or assume that a previously returned start is still available.
4. Every mutation affecting one resource's availability, including schedule edits, approval changes affecting new bookings, and confirmations, follows a consistent lock order. Use `transaction.atomic` and a PostgreSQL row lock on the resource before checking and mutating that resource's bookings. If a provider-wide operation affects multiple resources later, lock in sorted order. Use a PostgreSQL exclusion constraint on resource equality and occupied-range overlap for confirmed bookings. Add the `btree_gist` migration and define separate, explicit SQLite test coverage for behavior that does not depend on concurrency. PostgreSQL CI is authoritative for overlap prevention.
5. Pending requests and proposals do not reserve a slot. Revalidate listing state, expiry, schedule and capacity on confirmation or acceptance. If two requests overlap, at most one can confirm. Return a conflict and a way to choose or propose another start. A confirmed appointment's existing reservation remains in place while a reschedule is being negotiated. Accepting a reschedule moves it atomically. If acceptance fails, keep the old reservation.
6. Scope an idempotency key to the authenticated actor and action. Repeated requests with the same body return the prior result. Reuse with a different body returns a conflict. Roll back state and events together. Enqueue notification work only after commit. Job retries must not create duplicate notifications.

Recurring hours and one-off date overrides are common scheduling controls. PostgreSQL range exclusions are the database-level protection for overlapping reservations. Keep the full iCalendar interoperability work for the external-calendar milestone. [Cal.com availability](https://cal.com/help/availabilities/availability-dashboard-overview) · [PostgreSQL range constraints](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT) · [iCalendar RFC](https://www.rfc-editor.org/rfc/rfc5545)

## Booking lifecycle

| Action | Actor | Rules and result |
| --- | --- | --- |
| Request | Customer | Valid published listing and available start. Create requested booking and snapshot terms. |
| Confirm | Provider | Requested and unexpired. Recheck and reserve interval. Mark confirmed. |
| Decline | Provider | Requested. Close it with an optional customer-facing reason. |
| Propose alternate | Provider | Requested or confirmed. Replace any open proposal. Keep base status and original reservation if confirmed. |
| Accept alternate | Customer | Open, unexpired proposal. Recheck capacity and atomically confirm or move the booking. |
| Decline alternate | Customer | Resolve proposal. Leave booking and any original reservation in place. |
| Cancel | Either party | Requested or confirmed, subject to the disclosed cutoff and actor policy. Staff exceptions require an audit reason. Release any reservation. |
| Expire | System | Requested booking or proposal reaches its deadline. Expiring a proposal does not cancel a confirmed booking. |
| Complete | Provider | Confirmed and service end reached. Mark completed. |

Pilot defaults: request expiry is the earlier of 24 hours after submission and appointment start. Proposals expire by the earlier of 24 hours after creation, proposed start, and original start for confirmed bookings. All actions check expiry synchronously even if the expiry command has not run yet. Ship a Django management command for development and controlled execution. Freeze exact user-facing cancellation and escalation policy before verifying the local workflow. Tests use a controlled clock.

## Interfaces and access

| Surface | Proposed web routes and API |
| --- | --- |
| Public | `/services`, `/services/$slug`; `GET /api/services/?zip=&category=&q=&date=&page=`, `GET /api/services/{slug}/`, `GET /api/services/{slug}/availability/?from=&to=` |
| Customer | `/services/$slug/book`, `/account/bookings`, `/account/bookings/$id`; `POST /api/bookings/`, `GET /api/bookings/`, `GET /api/bookings/{id}/`, action endpoints for cancellation and proposal responses |
| Provider | `/provider/services`, `/provider/calendar`, `/provider/bookings`; scoped service, schedule, override and booking endpoints under `/api/provider/` |
| Staff | Django admin with approval and audited booking actions |

- Use DRF serializers and generate the TypeScript types from `backend/schema.yml`. Define payload examples and a mock fixture for each response before frontend agents wire routes. The contract must include status, version and permitted actions on booking details, pagination metadata, price in minor units, and canonical time fields.
- Proposed error contract: stable `code`, human-readable `detail`, optional field errors. Use 400 for invalid fields, 401 for unauthenticated access, 404 for private objects outside the caller's scope, and 409 for slot conflicts, stale versions or illegal state transitions. Keep existing authentication and CSRF handling.
- Public endpoints expose published listings and available starts only. Never return private schedule annotations, customer identity, or other bookings. Protect contact details and any future service addresses. Filter booking lists server-side by ownership or provider membership. Review audit access and avoid placing personal notes in logs.
- Cache public service metadata independently of availability. Avoid shared caching of private data and stale booking results. Revalidate affected availability and booking queries after mutations. Rate-limit booking writes and high-volume public queries with the existing application patterns.

## Offers after the booking pilot

A customer can post a structured job with category, ZIP, scope answers and desired time windows. Eligible providers can submit a private offer containing price, included work, expiration, and proposed time. The customer can accept one offer or close the request. Acceptance is atomic and idempotent, uses the same capacity rules, and creates a booking snapshot. Hide exact addresses and contact details until there is a booking. Decide provider eligibility, quote visibility, expiration, moderation, and whether competitive bidding is desirable before shipping. This flow is optional for listings with uncertain scope. Keep fixed-price appointments as the default entry point.

Add verified reviews tied to completed bookings, rebooking with current prices, reminders, and payments as separate features. Before in-app payments, define provider onboarding, fees, cancellation/refund policy, payout timing, webhook reconciliation, and support ownership. In-home scheduling adds address privacy, travel buffers, and service-area validation. Multi-worker scheduling adds independently bookable resources and assignment.

## Multi-agent delivery

Use a feature branch or integration branch from main. Each agent works in its own worktree and opens a focused PR against the integration target or its named prerequisite. The integrator publishes contract examples before parallel implementation and resolves shared-file edits.

| Workstream | Ownership | Dependencies and exit criteria |
| --- | --- | --- |
| A. Integration and contract | Django settings and root URLs, generated OpenAPI and frontend types, shared route tree, CI and integration | First publish route names, errors, models and fixtures. Regenerate shared artifacts once per merge wave. |
| B. Listings and discovery backend | Provider, coverage and listing data, public discovery endpoints, approval and fixtures | Depends on A's contract. Seed is repeatable. Verify unpublished data and private fields never appear publicly. |
| C. Availability and booking backend | Schedule/override models, availability calculator, booking actions, locks, constraints, expiry and event records | Depends on B model interfaces. Demonstrate UTC/DST correctness and PostgreSQL concurrent confirmation and rescheduling. |
| D. Customer UI | Public service routes, availability picker and customer booking routes | Develop against A fixtures in parallel with B/C. Connect to generated clients after contracts land. Verify stale slot recovery and sign-in continuity. |
| E. Provider UI | Provider routes, listing form, calendar, request queue | Develop against A fixtures in parallel with C. Verify weekly editing, overrides, timezones and request handling on mobile and desktop. |
| F. Operations and quality | Notification delivery, Playwright flows, observability and pilot runbook | Start fixtures and test design early. Integrate after booking events stabilize. Verify role boundaries, delivery retries and version conflicts. |

A owns edits to generated files and integration wiring. B and C coordinate migration numbering before merging. D and E coordinate shared components through A and own their route and component subtrees. F owns shared Playwright fixtures and integrated scenarios. Human-reviewed contract changes include updates to schema and examples and are communicated before dependent branches proceed.

### Merge waves and acceptance

1. **Contracts and discovery.** Approve product defaults and fixture examples. Land provider, coverage and listing models, seeds and read APIs. Join discovery frontend and server routes. Demo finding a service by ZIP, no-coverage behavior, and stable loading.
2. **Availability.** Land calculator and provider calendar APIs, then calendar UI and customer picker. Verify multiple weekly windows, closed days, one-off openings, buffers, notice, timezone display and both daylight saving transitions.
3. **Booking and operations.** Land state machine and concurrency protection before connecting customer and provider mutations. Demo request, confirm, decline, propose and accept, cancel, expire, and complete. Run conflicting requests through separate PostgreSQL connections and verify only one confirmation. Confirm a failed reschedule preserves the original reservation.
4. **Pilot and cutover.** Keep retail reachable while pilot routes are exercised. Switch the homepage and navigation only after the integrated flow works with seeded providers. No destructive retail migrations in the cutover. To roll back, restore the retail entry points while keeping booked appointments and provider access available.

### Verification matrix

- **Backend.** Ownership and publish state, price snapshot, timezone and DST, request expiry and idempotency, duplicate/failing actions, contradictory actions racing, overlapping appointments across different services on one calendar, rollback of failed writes, and audit/notification privacy.
- **Browser.** Separate customer and provider sessions, keyboard/calendar navigation, all request transitions, no available times, stale selection, reload and interrupted submissions, small screens, light/dark mode, and authorization failures. Use Chromium and WebKit as in the existing suite.
- **Operations.** Repeatable demo seeding and migrations, local PostgreSQL verification, notification retry and expiry runner, manual intervention playbook, and read-only audit of pilot bookings.
- **Pilot metrics.** Measure searches with available providers, request-to-confirmation conversion, provider response time, completed jobs and cancellation reasons. Use aggregate measures without storing unnecessary personal notes.

Open product decisions before local acceptance include the demo ZIPs and providers, response and cancellation policies, scope and pricing rules, customer notification channels, and whether staff or providers own listing approval after launch. Keep these visible at the contract review so no agent has to infer them.

## Local implementation status

As of 2026-12-16, every deliverable in the completion checklist and the full-site
workstreams below is implemented on the marketplace branch and runs locally with
seeded data and sandbox integrations. The acceptance record at the end of this
document maps each gate to the tests that verify it. Defaults chosen during
implementation are listed in the runbook. Review them before a real pilot.

## Pilot runbook

The [marketplace runbook](marketplace-runbook.md) covers:

- setup from an empty database (`make marketplace-demo`)
- the demo role accounts
- staff review
- worker startup and health
- payments and reconciliation
- reports
- the homepage switch and rollback
- troubleshooting

## Completion checklist

The checklist below completes fixed-price booking. Full site completion also requires the work and acceptance gates in the final section. A new customer and a new provider must be able to finish the entire flow through the web interface, with an explicit staff approval step. The demo must work from a clean database without manual SQL or pre-existing accounts. Quotes, marketplace payments, and in-home scheduling are required for full site completion.

| Order | Deliverable and ownership | Acceptance criteria |
| --- | --- | --- |
| 1 | **Provider application and approval.** Provider backend and UI owners add an application form, application status, staff approval and rejection with a recorded reason. | A fresh account can apply, see its status, and revise a returned application. A different account cannot read or modify it. Approval grants only the intended workspace membership. Repeated submission or approval cannot create duplicate providers or memberships. Staff decisions are audited. |
| 2 | **Publish the first service.** Provider UI and listing API owners add draft creation, listing edits, coverage management, availability preview, publication and pause. | An approved provider can publish a priced service with valid scope, duration, ZIP coverage and bookable hours. Invalid drafts explain what to fix. New listings appear for customers in covered ZIPs. Pausing stops new requests and keeps existing bookings visible. Concurrent editing produces a recoverable conflict. |
| 3 | **Finish booking and recovery.** Booking and customer UI owners disclose price, timezone, response deadline, cancellation rules, and private drop-off instructions. Use the backend to return allowed actions and add clear stale-time recovery. | Customers can sign up from a booking, return to their selection, and retry after a slot conflict without losing notes. Confirm, decline, alternate proposal and response, cancel, expire, and complete have consistent states on both sides. Protected details are visible only to authorized users. A failed reschedule keeps the original reservation. |
| 4 | **Close reliability and usability gaps.** QA and operations owners test the whole lifecycle, tighten role boundaries, and validate publication, calendar, and worker behavior. | PostgreSQL race tests cover cross-service overlaps and failed reschedules. DST tests cover missing and repeated local times. Worker tests cover expiry, retry, and normal duplicate suppression. Chromium and WebKit cover new provider through completed booking, including a narrow viewport. Check keyboard navigation, visible focus, both themes, reduced motion, loading, empty, and error states. |
| 5 | **Exercise cutover and finish the handoff.** Integration owner verifies a fresh setup with local PostgreSQL, updates the runbook, and checks both homepage modes. | Schema generation, migrations, backend and frontend checks, build, and browser tests pass. The locally enabled services homepage works, the retail entry point remains available, and rolling back the homepage switch preserves bookings. The runbook explains setup, demo roles, staff review, worker startup, and reports. |

Merge the application and approval contract first. Booking polish can proceed in parallel with provider publishing after that contract is stable. Integrate on one branch, then run the full acceptance suite against the combined result. Record each criterion as verified or explicitly outstanding before calling the release complete.

## Full site completion

Complete the fixed-price booking checklist and every workstream below before calling the site done. The entire marketplace must run locally with seeded data and sandbox integrations. Use test accounts and sandbox integrations for payments and calendar sync. Hosting, deployment, and public launch are outside the scope of this plan.

| Workstream | Deliverable | Acceptance gate |
| --- | --- | --- |
| Job posts and quotes | Structured job requests, matching by coverage and category, private provider offers, expiry, withdrawal, and acceptance. | A customer can compare offers and accept exactly one. Concurrent acceptance cannot create two bookings. Contact details and exact addresses stay private until the intended parties are authorized. |
| In-home services | Address collection, service-area validation, custom scope, travel buffers, and clear arrival instructions. | A customer can book an eligible address. Providers cannot confirm overlapping jobs or jobs without enough travel time. Unauthorized users cannot read private address details. |
| Payments and payouts | Provider onboarding, customer charges, receipts, fees, payout status, refunds, and reconciliation. Finalize the funds flow and cancellation policy before implementation. | Sandbox tests cover failed and successful charges, repeated and out-of-order events, partial and full refunds, and payout failures. Staff can audit any payment against its booking. |
| Reviews and repeat bookings | Verified reviews after completed appointments, reporting and moderation, and rebooking with current terms. | Only the customer on a completed booking can review it. Rebooking uses current pricing, scope, and available times. |
| Provider operations | Team membership and permissions, individual calendars, recurring availability and closures, and documented external calendar sync. | Changes respect existing reservations. Staffing changes, overlapping schedules, and integration failures have recoverable outcomes. |
| Marketplace operations | Staff queues for provider approval, listing and review moderation, booking exceptions, disputes, refunds, and support history. Customer and provider notification preferences and delivery status. | Staff actions are permission-checked and audited. Both parties can tell what happened and what they need to do next. |
| Cutover and release quality | Localstead as the primary site, branded account and recovery screens, responsive and keyboard-accessible workflows, migration and rollback instructions, and operational monitoring. | Run complete direct booking and quoted in-home booking journeys from a clean database through payment, completion, review, and reconciliation. Test Chromium and WebKit. Verify rollback preserves appointments and payment history. |

Order the work so onboarding and publish controls land first, then finish the booking lifecycle. Build quotes and in-home eligibility against that booking contract. Integrate payments after booking and cancellation rules are stable. Run the combined release checks after operations and moderation are wired. Document remaining product decisions before their dependent work begins, including fees, refund rules, provider verification, service categories, and calendar integrations.

## Feature specifications and acceptance tests

The rules below apply to the local application with seeded accounts and sandbox integrations. For each workstream, land the data model and API contract before connecting the UI. Every acceptance test needs an explicit starting state and an observable result in the UI or database.

### Provider applications and publishing

- **Application.** A signed-in account can save a draft with business name, contact details, service categories, ZIP coverage, and operating mode. Submission creates a reviewable revision. Staff can approve, reject, or return it with a reason. Providers can revise returned applications. Show status and next action in the workspace.
- **Ownership.** Approval creates the provider and owner membership in one transaction. Repeated approval cannot create duplicate records. Provider owners invite and remove team members. Role checks distinguish editing listings, managing calendars, handling appointments, and viewing financial records. Removing a member revokes access and preserves their historical actions.
- **Publishing.** Providers create drafts and preview the customer view. Publishing requires approval, eligible coverage, explicit scope and exclusions, a valid price and duration, and configured availability. Pausing removes the listing from discovery and prevents new requests while preserving active bookings. Keep versions for concurrent edits and snapshot published terms on each booking.
- **Verify.** Exercise draft, returned, approved, published, paused, and republished states. Test cross-account access, duplicate approval, stale edits, and publishing with missing requirements.

### Discovery, direct booking, and provider calendars

- **Discovery.** Search by ZIP and service, with date, price, and delivery-mode filters. Shareable URLs restore filters on refresh. Results distinguish no coverage, no matching services, and no availability. Detail pages show the provider, verified rating if available, price, scope, duration, and terms. Use paginated results with stable ordering.
- **Availability.** Support weekly windows, date overrides, closures, minimum notice, buffers, and staff assignments. Show timezone and preview public slots. Verify existing reservations when changing hours or assignments. A customer chooses an exact start returned by the backend. Pending requests do not hold capacity.
- **Booking.** Carry the selection through sign-in and disclose price and cancellation rules before submission. Recheck capacity when confirming or accepting a new time. Show deadlines, status history, and available actions per actor. A stale slot lets the customer select another time without losing notes. Rescheduling retains the old reservation until the replacement succeeds.
- **Verify.** Test simultaneous confirmations, adjacent appointments, DST transitions, stale selections, failed reschedules, and cancellation and expiry. Confirm that provider-level and member-level capacity rules give consistent results across service types.

### Job posts, quotes, and in-home services

- **Posting and matching.** A customer submits structured scope, ZIP, preferred times, and optional notes. Eligible providers receive scoped access. Keep the address and personal contact fields private. Customers can close or let a job expire. Providers can submit, revise, or withdraw offers with scope, price, proposed time, and expiry.
- **Acceptance.** Show the exact offer revision before acceptance. Accept one live offer transactionally, revalidate provider coverage and capacity, and snapshot accepted terms on the booking. Reject stale or concurrent acceptance and tell the customer which options remain. Reuse the booking lifecycle for subsequent changes.
- **At-home operations.** Validate service-area eligibility and collect the exact address in a private record. Release it to the assigned provider only when the booking permits access. Apply configurable travel buffers to adjacent appointments. Show arrival instructions only to authorized actors. Separate in-home policies from drop-off policies.
- **Verify.** Race two offer acceptances, revise an offer after the customer opens it, and test coverage, travel conflicts, withdrawal, expiry, and address visibility before and after booking.

### Payments, refunds, and payouts

- **Customer charges.** Define the charge timing and cancellation rules before wiring the UI. Use sandbox payment-provider interfaces and store amounts in minor units. Build payment status independently of booking status, with visible recovery for declined or interrupted payments. Keep raw card data out of the application.
- **Ledger and provider balance.** Link charges, platform fees, refunds, and payout entries to immutable booking references. Track transfer and payout state separately. Verify and deduplicate payment events. Reconcile out-of-order events against provider state and expose mismatches in the staff workspace.
- **Refunds.** Calculate permitted amounts from the booking’s snapshotted terms. Record staff overrides with a reason, prevent refunds above the remaining settled amount, and show refund status to the customer. Use idempotency keys for charge, refund, and payout operations.
- **Verify.** Run sandbox success, decline, retry, duplicate events, partial and full refunds, failed payouts, and reconciliation drift tests. Confirm the appointment and payment histories explain the resulting balance.

### Verified reviews and rebooking

- **Who can review.** Only the customer who booked a completed appointment can review its provider. This applies to both direct bookings and accepted quotes. Confirmed, requested, cancelled, declined, and expired appointments are ineligible. Payment alone does not qualify. Derive the reviewer and provider from the authenticated session and booking. Staff must be able to investigate and reverse an erroneous completion as an audited exception.
- **One review per appointment.** Enforce a unique booking reference in the database. Store a required one-to-five rating, optional bounded comment, timestamps, and moderation state. An eligible customer can edit or remove their own review. A repeat appointment can earn a new review. Concurrent submissions cannot produce duplicates.
- **Customer and public UI.** Show “Review provider” on an eligible completed appointment and “Edit review” after submission. Show a verified-job label on public reviews. Provider pages display rating average, review count, and recent reviews. Listing pages can show service-specific reviews with the count clearly labeled. Derive public aggregates from visible reviews and update them on edit, removal, or moderation. Keep booking identifiers, notes, addresses, and private contact details out of the public response.
- **Provider and staff UI.** Providers can see reviews and report abuse. They cannot change ratings or remove reviews. Staff can hide or restore a review with an audit reason. If an appointment is invalidated, withdraw its review from public display and keep its audit history.
- **Rebooking.** Reopen the service with current terms and availability. Disclose changed prices and disabled listings. Require a new confirmation and booking, with no review carried forward.
- **Verify.** Cover another customer’s booking, provider self-review, every ineligible status, simultaneous submissions, edits, removal, moderation, and completion reversal. Confirm counts and averages reflect those changes and no private booking fields reach the public API.

### Staff operations, support, and local acceptance

- **Operations.** Give staff queues for applications, reported listings and reviews, booking exceptions, refunds, and payment mismatches. Filter by status and show the accountable actor and history. Separate read access from mutation privileges. Audit decisions without copying customer notes into logs.
- **Notifications.** Show in-app status history as the source of truth. Queue updates after committed actions, track delivery and retries, and expose worker status locally. Test failed delivery, duplicate events, and expiry without sending real messages.
- **Release checks.** From a fresh database, run the provider application-to-publishing flow, a completed direct booking with a verified review, and a completed quoted in-home booking with a sandbox payment. Exercise refunds and reconciliation. Run PostgreSQL concurrency tests, mobile and desktop Chromium/WebKit flows, and keyboard and reduced-motion checks. Include seeded roles, commands, and troubleshooting in the local runbook.

### Acceptance record

Verified on 2026-12-16 against PostgreSQL 17 (backend) and isolated local services
(browser).

- **Backend:** 65 pytest tests.
- **Browser:** 58 Playwright tests in Chromium and WebKit.
- **Frontend:** lint, TypeScript, Vitest and the production build.
- **Schema:** `make schema --fail-on-warn`.

| Gate | Status | Verified by |
| --- | --- | --- |
| 1. Application and approval | Verified | `test_onboarding.py` (drafts, revisions, cross-account access, duplicate approval, audit); `service-release.spec.ts` (apply, return, revise, approve in the browser) |
| 2. Publish the first service | Verified | `test_onboarding.py` (publish problems, stale version); `test_lifecycle.py` (pause keeps bookings); `service-release.spec.ts` (hours, draft, missing-exclusions message, publish, customer search) |
| 3. Booking and recovery | Verified | `test_lifecycle.py` (allowed actions, cutoff, failed reschedule keeps reservation, privacy); `service-release.spec.ts` (sign up from a booking with time and notes kept); `service-booking.spec.ts` |
| 4. Reliability and usability | Verified | `test_lifecycle.py` (DST spring/fall, cross-service race); `test_booking.py` (concurrent confirmation); `test_operations.py` (retry, backoff, failure, skip, heartbeat); `service-quality.spec.ts` (axe light/dark, keyboard focus, reduced motion, 375 px); release journey at 390 px in both browsers |
| 5. Cutover and handoff | Verified | `service-quality.spec.ts` (both homepage modes, bookings reachable after rollback); runbook; `make check`, `make schema`, `make e2e` |
| Job posts and quotes | Verified | `test_quotes.py`, `test_quote_rules.py` (single acceptance under race, revision shown, coverage, expiry, withdrawal, address privacy) |
| In-home services | Verified | `test_quotes.py` (travel buffers, private address before and after booking); `service-booking.spec.ts` (in-home quote end to end) |
| Payments and payouts | Verified | `test_stripe_checkout.py`, `test_staff_operations.py` (failed/successful charges, duplicate and out-of-order events, partial/full refunds, payout failure, reversal); quote journey (pay, partial refund, completion, payout, fee, `reconcile_service_payments`) |
| Reviews and rebooking | Verified | `test_review_rules.py`, `test_service_reviews.py` (every ineligible status, concurrency, moderation, completion reversal); release journey (verified review shown publicly) |
| Provider operations | Verified | `test_booking.py` (staff calendars); `test_operations.py` (member removal and staff-hour changes protect appointments, calendar sync status); `test_calendar_import.py` |
| Marketplace operations | Verified | `test_staff_operations.py` (read vs act permissions, audit, queues); `test_operations.py` (notification preferences, per-viewer delivery status, worker health) |
| Cutover and release quality | Verified | Password reset (`test_operations.py`); branded `/services` account and recovery screens; both journeys from a clean database in both browsers |

Remaining product decisions, not engineering gaps:

- The fee, cancellation windows and refund policy in the runbook.
- Whether provider verification needs documents beyond staff review.
- The final category list.
- Whether to add a live calendar provider (Google or Microsoft) beyond iCalendar
  files.

Stripe runs in test mode only, and email uses the console backend.
