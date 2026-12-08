# Project knowledge (verified facts only)
Source for README, slides and speaker notes. Last verified 12:36 IST, G4.

## Code map
| Concern | Where |
|---|---|
| Pure rules: overlap, slot validity, least-loaded pick | src/lib/scheduling.ts |
| Availability, locked booking transaction, constraint error mapping | src/lib/booking.ts |
| Ownership scoping, DTOs, schedule, cancel eligibility | src/lib/appointments.ts |
| Error envelope, role guard, validation, CSRF check | src/lib/http.ts |
| Database sessions (SHA-256 of token stored; httpOnly, SameSite=Lax cookie) | src/lib/auth.ts |
| API types and zod schemas | src/lib/contract.ts |
| Schema; exclusion constraints | prisma/schema.prisma; prisma/migrations/0001_init |
| Status compare-and-set, cancel, remarks | src/lib/lifecycle.ts |
| Resource view and guarded availability toggle | src/lib/resources.ts |
| KPIs, volume, revenue, utilization | src/lib/analytics.ts, src/lib/metrics.ts |
| Fictional demo appointments (additive, idempotent) | prisma/seed-demo.ts |
| HTTP and concurrency tests | tests/booking.test.ts, tests/operations.test.ts |
| Safeguard check on any database | scripts/check-db.cjs |

## Design decisions
- Two layers against double booking: advisory transaction lock 7001 around read-then-insert, plus GiST exclusion constraints on bay, technician and vehicle (cancelled rows excluded).
- READ COMMITTED so that reads after acquiring the lock see the previous holder's commit.
- Half-open intervals: a job may start the minute another ends.
- Trade-off: one global lock serialises all bookings. Fine for one centre; per-day locks would scale further.
- IST is a fixed +05:30 offset (no DST).

## Verified results
- `npm run typecheck`, `npm run build`: pass.
- `npx vitest run`: 15/15 over real HTTP against the production build and local PostgreSQL 17.
- Two simultaneous requests for the last bay, five rounds: one 201 and one 409 each time; 3 rows per slot.
- Ten simultaneous requests for one slot: 3 created, 7 rejected.
- Neon (PostgreSQL 18.7, btree_gist 1.8): constraints present, overlap insert rejected, advisory lock serialises through the pooled connection, no leftover rows.

## Deployment
- https://slotsync-theta-khaki.vercel.app, Vercel (region sin1) with Neon Singapore; code b08f8cc, deployed by CLI.
- `vercel-build` runs `prisma migrate deploy` before `next build`. `DATABASE_URL` and `DIRECT_URL` are sensitive production variables.
- `GET /api/health` returned 200 `{"ok":true,"services":6}`.
- `node scripts/smoke.mjs <url>` on production: 12/12 (logins, cookie flags, real booking SS-QWNKTX for 9 Dec, vehicle conflict, manager schedule, 404/403/401).
- After the frontend merge, local tests: 15/15.

## G3 mechanisms
- Status change: `updateMany where {id, status: fromStatus}` plus history insert in one transaction; the loser of a race gets 409 STALE_STATUS.
- Check-in compares IST calendar dates. Customer cancel needs start - now >= 120 min.
- Cancel and availability toggle take the same advisory lock as booking. Cancelled rows are excluded from capacity and constraints.
- Revenue = booked price of non-cancelled appointments scheduled in the period. Volume = their count per IST day. Utilization = reserved minutes / (540 x days).

## G3 evidence
- `npx vitest run`: 30/30, including the exact two-hour boundary, capacity release, all legal and illegal transitions, early check-in, simultaneous status updates, analytics against known rows, and a read from a freshly started server.
- Booking against deactivation, 12 rounds: only 201/409 or 409/200, both seen; never both succeeding.
- Production (8a40ccf): smoke 19/19. Demo seed: 38 appointments added to Neon, none overwritten.

- Frontend session, headless Edge on a local build: four lifecycle steps, remark, both cancellations, resource toggle and refusal, analytics ranges, search and status filter, booking conflict recovery, keyboard booking and drawer, 390px layouts without page overflow. Screenshots: ../mock2-ui/screenshots/final-*.

## G4 architecture and trade-offs
| Feature | Code | Trade-off |
|---|---|---|
| Reschedule (POST /api/appointments/:id/reschedule) | src/lib/reschedule.ts | Reuses the global lock; keeps the same bay when free; technician chosen by the workload rule. `fromStartAt` makes a second concurrent move fail instead of overwriting. |
| Alternatives (GET /api/availability/alternatives) | getAlternatives in src/lib/booking.ts | One window read, computed in memory; nearest-first ranking, not an optimiser. |
| Heatmap (GET /api/manager/heatmap) | src/lib/heatmap.ts | Computed on request; capacity uses all bays because availability history is not stored. |

- Status updates now also require the start time to be unchanged, so a reschedule cannot slip a job past the check-in date rule.
- Migration 0002 adds nullable `AppointmentEvent.reschedule` (JSON: previous and new start, bay, technician).

## G4 evidence
- Pre-enhancement checkpoint: b33b860 (tag `pre-g4`, Vercel deployment slotsync-g4v4z69p9, still Ready). Earlier release tag `g3-release-8a40ccf`.
- Production concurrency before G4 (b33b860): three last-bay races 201/409 SLOT_UNAVAILABLE with 3 rows each; burst of 10 gave 3 created, 7 rejected; 12 fixture appointments and 2 accounts removed.
- `npx vitest run`: 43/43. New: forced history failure rolls the move back; two-hour boundary; own-reservation exclusion; reschedule against booking, reschedule, cancel and deactivation; exact alternative ranking and tie-break; stale suggestion rejected; heatmap values from known rows.
- Production (afc4b95): smoke 28/28.
- Frontend session, local build at 1440 and 390px: conflict to alternatives to rebooking; reschedule with current time disabled, conflict keeping the original, move and audit line; heatmap week switching and cell details. No app console errors. The forced conflicts were VEHICLE_CONFLICT; an all-bays-full conflict was not forced in the UI (it is covered by API tests). Screenshots: ../mock2-ui/screenshots/g4/.

## G5 hardening
- Login throttle: src/lib/rate-limit.ts, table LoginThrottle (migration 0003), called by src/app/api/auth/login/route.ts. Keys, thresholds and limits: README "Sign-in rate limiting".
- Allocation: pickResource in src/lib/scheduling.ts already balanced booking; the only change is that rescheduling no longer prefers the current technician.
- `npx vitest run`: 53/53 (tests/hardening.test.ts: 12 parallel guesses give 5x401 and 7x429; expiry; reset on success; 30 per address with at most 31 rows; unequal loads, ties, inactive and busy technicians, two simultaneous bookings, reschedule).
- Production (24bdf3f code): smoke 33/33, including the expected technician computed from the live schedule, and 401 x5 then 429 with Retry-After 899.
- Calendar export was not built (time budget).

## v1.2: after booking
| Feature | Code | Trade-off |
|---|---|---|
| Delay ETA | src/lib/delays.ts, POST .../eta, migration 0004 | `etaAt` is separate from the reserved interval; compare-and-set on the ETA seen; risk computed on read. |
| Exports | src/lib/exports.ts, .../calendar, /api/manager/export | Built on request from stored rows; UTC times avoid a VTIMEZONE block. |
| Waitlist | src/lib/waitlist.ts, `reserve` in booking.ts, migration 0005 | Normal booking and claims share one allocation routine and lock; partial unique index forbids duplicates; matching on demand, no jobs. |
| Feedback | src/lib/feedback.ts, migration 0006 | Primary key on appointment id settles double submits. |

- `npx vitest run`: 73/73. New: ETA authorization, states, concurrency, unchanged availability; ICS escaping and folding; CSV formula neutralisation and range bounds; waitlist ownership, duplicates, limit under concurrency, stale claim, simultaneous claims, forced rollback; feedback once and owner only.
- Production (080d876, with all screens): smoke 53/53 at 13:42 IST. The new screens were checked on local builds by the frontend session; not checked: .ics in a calendar app, CSV in Excel, a physical phone, a screen reader.
- Each smoke run leaves fictional records: cancelled bookings, one completed job with a delay and a rating, and closed waitlist entries.
- Rollback point before this phase: tag g5-release-e85e8cf.

## Limitations
- Delays do not move reservations: a later booking on a delayed bay or technician needs manual handling. No notifications.
- A completed appointment whose scheduled end is still ahead blocks deactivation (literal reading of the requirement).
- Login limiting is per address, with no multi-factor sign-in. Appointment list capped at 300. Expired sessions are not purged.
- Screens were verified on a local build, not on the deployed site.
- `npm audit` reports findings in development tooling (Prisma CLI, Vitest).
