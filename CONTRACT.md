# Contract v1.1
Types, zod request schemas and status tables: `src/lib/contract.ts` (authoritative). Client: `src/lib/api-client.ts`.

Envelope `{data}` or `{error:{code,message,fields?}}`. Instants are ISO UTC; `date` params are IST `YYYY-MM-DD`.
Mutations require `content-type: application/json` and same origin.

## Endpoints
| Method, path | Role | Notes |
|---|---|---|
| POST /api/auth/login, /api/auth/logout; GET /api/auth/me | any | cookie `ss_session`; bad credentials 401 |
| GET /api/services | signed in | |
| GET, POST /api/vehicles | customer | own only |
| GET /api/availability | customer | every 15-min start that fits 09:00-18:00, each with `available` |
| GET /api/appointments | both | customer: own. manager: all, with q (customer, registration, reference), date, serviceId, status |
| POST /api/appointments | customer | only vehicleId, serviceId, startAt (strict); 201 |
| GET /api/appointments/:id | both | customer: own |
| POST /api/appointments/:id/status | manager | `{fromStatus,toStatus,remark?}` |
| POST /api/appointments/:id/cancel | both | manager must give a reason |
| POST /api/appointments/:id/remarks | manager | visible to the customer |
| GET /api/manager/resources, /schedule, /analytics | manager | |
| PATCH /api/manager/resources/:kind/:id | manager | `{isActive}`; kind is bay or technician |

Pages: `/login`, `/dashboard`, `/book`, `/vehicles`, `/appointments/[id]`, `/manager`, `/manager/appointments`, `/manager/resources`, `/manager/analytics`.

List order: newest start first. Search and filters apply to managers only. Impossible dates are rejected.

## Google sign-in (optional; browser navigations, not JSON)
- GET /api/auth/google: redirects to Google. GET /api/auth/google/callback: issues `ss_session` and redirects to the portal, or to /login?google=failed|no_account|unavailable.
- GET /api/auth/google/status: `{ enabled }`.
- Existing users only, matched by a Google-authoritative verified email (Gmail or Workspace). No accounts are created and roles never change.

## Errors
- 400 VALIDATION, INVALID_SLOT (past, off-grid, outside hours, beyond 60 days)
- 401 UNAUTHENTICATED; 403 FORBIDDEN (wrong role)
- 404 NOT_FOUND (also another customer's record)
- 409 SLOT_UNAVAILABLE, VEHICLE_CONFLICT, DUPLICATE_REGISTRATION, INVALID_TRANSITION, STALE_STATUS, CANCEL_NOT_ALLOWED, RESOURCE_IN_USE

## Lifecycle
CONFIRMED → CHECKED_IN → IN_PROGRESS → READY_FOR_PICKUP → COMPLETED; CONFIRMED → CANCELLED. No skipping or reopening.
Check-in only when today (IST) >= appointment date. Customer cancel: own, CONFIRMED, at least 120 min before start. Manager cancel: CONFIRMED plus reason.
Every change writes an AppointmentEvent (actor, time) in the same transaction; the update is `WHERE status = fromStatus`, 0 rows gives STALE_STATUS.

## Scheduling
Half-open `[start,end)`. One transaction under `pg_advisory_xact_lock(7001)`, shared by booking, cancel and resource toggle:
re-read active resources and overlaps (status != CANCELLED), check the vehicle, pick the least-loaded free technician and bay that day, insert appointment and event.
Backstop: GiST exclusion constraints on bay, technician and vehicle. Reference `SS-XXXXXX`, unique.
Deactivation is refused if any non-cancelled appointment has endAt > now.

## Analytics (from..to inclusive IST, default today-6..today, max 62 days)
- todayTotal (today's non-cancelled), upcoming (CONFIRMED, start > now), inService (IN_PROGRESS), checkedIn (CHECKED_IN): ignore the range.
- completed, cancelled: by scheduled date in range. estimatedRevenueInr: price sum of non-cancelled in range (booked value, not payments).
- volume: non-cancelled count per day, zero-filled.
- utilization: non-cancelled reserved minutes / (540 × days) × 100 per bay and technician. Daily views use days = 1.

## Examples
```
POST /api/appointments {"vehicleId":"<id>","serviceId":"brake","startAt":"2026-12-09T04:30:00.000Z"}
201 {"data":{"reference":"SS-7K2M9Q","status":"CONFIRMED","endAt":"2026-12-09T05:00:00.000Z","priceInr":499,
     "technician":{"id":"tech-1","name":"Arjun Rao"},"bay":{"id":"bay-1","name":"Bay 1"}}}   (abridged)
409 {"error":{"code":"SLOT_UNAVAILABLE","message":"That slot was just taken. Pick another time."}}
```
Seed ids: services general, oil, brake, alignment, inspection, ac; bays bay-1..3; technicians tech-1..4.
Demo logins: manager@slotsync.test, asha@slotsync.test, rohan@slotsync.test (password in prisma/demo.ts).

## v1.1 additions (all additive)
| Method, path | Role | Notes |
|---|---|---|
| POST /api/appointments/:id/reschedule | owning customer | `{fromStartAt,startAt}`; own CONFIRMED, at least 120 min before the original start; keeps reference, vehicle, service, duration, price |
| GET /api/availability?...&appointmentId= | customer | ignores that appointment's own reservation |
| GET /api/availability/alternatives | customer | up to 3 free starts, closest first (ties: earlier), searched from 2 days before to 7 days after the requested date |
| GET /api/manager/heatmap?from&to | manager | at most 7 days, default today-6..today, hourly buckets |

Reschedule errors: 400 INVALID_SLOT; 409 RESCHEDULE_NOT_ALLOWED, STALE_STATUS, SLOT_UNAVAILABLE, VEHICLE_CONFLICT. Any failure leaves the original booking unchanged.
Alternatives are suggestions only: booking and rescheduling revalidate under the lock.
Heatmap = reserved bay occupancy, not market demand: non-cancelled minutes overlapping each IST hour / (60 x all bays). `appointments` counts jobs overlapping the hour.
Sign-in limit: POST /api/auth/login returns 429 RATE_LIMITED with Retry-After (seconds) after 5 attempts per email and address, or 30 failures per address, in 15 minutes.
Allocation: fewest non-cancelled reserved minutes that IST date among those free for the interval, ties by lowest id. Reschedule uses it for the technician and keeps the bay if free.

## v1.2 (additive; released group by group: A delays, B exports, C waitlist)
### A. Service delays
- `endAt` stays the planned reservation. `estimatedCompletionAt: string|null` (new, on every summary and detail) is the revised customer-facing ETA. Reservation and price never change.
- POST /api/appointments/:id/eta, manager: `{fromEstimatedCompletionAt: string|null, estimatedCompletionAt, reason}` (from = value on screen; reason 1..500) returns AppointmentDetail. Only CHECKED_IN or IN_PROGRESS (409 ETA_NOT_ALLOWED); ETA in the future, after the start, within 72 h of planned end (400 VALIDATION); stale `from` is 409 STALE_STATUS.
- Detail adds `canUpdateEta: boolean`, `delayRisk: DelayRisk[]|null` (null for customers), and `events[].eta: {fromAt: string|null, toAt}|null` (reason is `events[].remark`).
- Schedule adds `delayRisks: {appointmentId, reference, estimatedCompletionAt, affected: DelayRisk[]}[]`.
- `DelayRisk = {appointmentId, reference, startAt, resources: ("bay"|"technician")[], overlapMin}`: a later booking on the same bay or technician starting before the ETA. A warning, not a booking conflict.
### B. Exports (file downloads: use a plain link, not the JSON client)
- GET /api/appointments/:id/calendar, owning customer, CONFIRMED only (else 409 EXPORT_NOT_ALLOWED): .ics. api.calendarUrl(id).
- GET /api/manager/export?from&to, manager, IST dates, default today-6..today, max 62 days: CSV. api.exportUrl({from,to}).
### C. Waitlist (customer only; an opportunity is not a reservation or a priority)
- GET /api/waitlist: `WaitlistEntry[]`, ordered by date, fromMin, createdAt.
- POST /api/waitlist `{vehicleId, serviceId, date, fromMin, toMin}` (IST minutes, 15-min grid, 540..1080, window at least the service duration; date today..+60): 201 WaitlistEntry. 409 WAITLIST_DUPLICATE (one WAITING entry per vehicle, service, date) or WAITLIST_LIMIT (10 waiting).
- POST /api/waitlist/:id/withdraw: WaitlistEntry. POST /api/waitlist/:id/claim `{startAt}`: 201 AppointmentDetail, entry becomes CONVERTED. 409 WAITLIST_CLOSED, SLOT_UNAVAILABLE, VEHICLE_CONFLICT; 400 INVALID_SLOT. A failed claim leaves the entry WAITING.
- `WaitlistEntry = {id, vehicle, service, date, fromMin, toMin, status: "WAITING"|"WITHDRAWN"|"CONVERTED"|"EXPIRED", appointmentId: string|null, createdAt, opportunities: {startAt, endAt}[]}` (up to 3, earliest first; only while WAITING).
- api.waitlist(), api.joinWaitlist(b), api.withdrawWaitlist(id), api.claimWaitlist(id, {startAt}).
### D. Service feedback
- POST /api/appointments/:id/feedback, owning customer: `{rating: 1..5, comment?}` (comment max 500): 201 AppointmentDetail. Once, COMPLETED only (409 FEEDBACK_NOT_ALLOWED). Detail adds `canGiveFeedback` and `feedback: {rating, comment, at}|null`. api.addFeedback(id, b).
