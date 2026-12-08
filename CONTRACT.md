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
