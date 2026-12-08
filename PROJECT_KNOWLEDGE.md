# Project knowledge (verified facts only)
Source for README, slides and speaker notes. Last verified 11:46 IST, G2.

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
| HTTP and concurrency tests | tests/booking.test.ts |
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

## Limitations
- Not built yet: status changes, cancellation, remarks, resource management, analytics. UI covers only login, dashboard, booking and the manager day board.
- No login rate limiting. Appointment list capped at 300. Expired sessions are not purged.
- Concurrent requests were tested locally, not against the deployed app.
- I have not visually checked the deployed screens; the frontend session reported a local live booking.
- `npm audit` reports findings in development tooling (Prisma CLI, Vitest).
