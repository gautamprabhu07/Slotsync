# Project knowledge (verified facts only)
Source for README, slides and speaker notes. Last verified 11:37 IST, G2.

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

## Limitations
- Not built yet: status changes, cancellation, remarks, resource management, analytics. No UI merged. Not deployed.
- No login rate limiting. Appointment list capped at 300. Expired sessions are not purged.
- Concurrency has not been load-tested on the deployed app.
- `npm audit` reports findings in development tooling (Prisma CLI, Vitest).
