# SlotSync

Vehicle service booking for customers, and scheduling, resource and analytics tools for the service centre manager.

**Live:** https://slotsync-theta-khaki.vercel.app

## Demo accounts
Password for all three: `SlotSync@123` (fictional accounts, also in `prisma/demo.ts`).

| Role | Email |
|---|---|
| Manager | manager@slotsync.test |
| Customer | asha@slotsync.test |
| Customer | rohan@slotsync.test |

## What it does
- **Customer:** dashboard, vehicle registration, six-service catalogue, guided booking with real availability, tracking with history and remarks, rescheduling, cancellation.
- **Manager:** daily schedule by bay or technician, appointment search and filters, status updates, remarks, cancellation, resource availability, analytics, weekly occupancy heatmap.
- **When a slot is gone:** up to three nearby free times are suggested (no AI service involved).

## Stack
Next.js 16 (App Router and Route Handlers), React 19, TypeScript, Tailwind CSS 4, Prisma 6, PostgreSQL, database-backed sessions, zod, Vitest. Hosted on Vercel with Neon PostgreSQL (Singapore).

## Run locally
Needs Node 20+ and PostgreSQL 15+ with permission to create the `btree_gist` extension.

```bash
npm install
cp .env.example .env        # set DATABASE_URL and DIRECT_URL
npm run db:migrate
npm run db:seed             # accounts, services, bays, technicians
npm run db:seed-demo        # optional fictional appointments around today
npm run dev
```

## Tests
Tests run over real HTTP against the production build and a disposable database whose name must end in `_test` (it is truncated).

```bash
npm run build
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/slotsync_test npm test
```

In PowerShell set `$env:TEST_DATABASE_URL` first, then run `npm test`.

| Check | Result |
|---|---|
| `npm test` | 43 of 43 pass |
| Two simultaneous requests for the last bay, 5 rounds | one 201 and one 409 every round |
| Ten simultaneous requests for one slot | 3 booked, 7 rejected |
| Booking against deactivation, 12 rounds | both outcomes seen, never both succeeding |
| `node scripts/smoke.mjs <url>` on production | 28 of 28 checks pass |
| `scripts/prod-concurrency.cjs` on production (temporary fixtures, removed after) | 3 races: one 201 and one 409 each; burst of 10 booked 3 |
| `node scripts/check-db.cjs` on Neon | constraints present, overlap rejected, lock serialises |

## Scheduling rules
- Open 09:00 to 18:00 Asia/Kolkata, every day. Starts every 15 minutes. 3 bays, 4 technicians.
- Intervals are half-open `[start, end)`, so back-to-back jobs are allowed.
- Booking, cancellation and resource changes run under one PostgreSQL transaction advisory lock.
- GiST exclusion constraints independently forbid overlapping bay, technician or vehicle rows (cancelled rows excluded).
- The server decides duration, price and allocation (least-loaded free technician and bay that day).
- Lifecycle: Confirmed → Checked in → In progress → Ready for pickup → Completed. Confirmed → Cancelled.
- Customers cancel with at least two hours' notice; managers must give a reason.

## Enhancements
- **Rescheduling:** own confirmed bookings, at least two hours before the original start. Same lock and rules as booking, ignoring the booking's own reservation. Reference, vehicle, service, duration and price are kept; the move and its audit record commit together or not at all.
- **Alternative slots:** the three free starts closest to the requested time (ties go earlier), searched from 2 days before to 7 days after with one read of that window. Suggestions are revalidated on confirmation.
- **Occupancy heatmap:** non-cancelled reserved minutes overlapping each IST hour, divided by 60 x number of bays, for up to 7 days. It shows booked capacity, not market demand.

## Analytics definitions
- Revenue: booked price of non-cancelled appointments scheduled in the period (not payments).
- Volume: non-cancelled appointments per IST day.
- Utilization: reserved minutes / (540 × days) per bay or technician.

## Security
Server-side role and ownership checks; another customer's record returns 404. Passwords hashed with bcrypt. Session tokens stored only as SHA-256 hashes in an HttpOnly, SameSite=Lax cookie (Secure in production). Mutations require JSON and a matching origin. Inputs validated with zod.

## Layout
| Path | Contents |
|---|---|
| `src/app/api` | Route handlers |
| `src/lib` | Scheduling, lifecycle, resources, analytics, auth, contract |
| `src/app`, `src/components` | Screens |
| `prisma` | Schema, migrations, seeds |
| `tests`, `scripts` | Tests, smoke and database checks |

API details: [CONTRACT.md](CONTRACT.md). Verified facts and code pointers: [PROJECT_KNOWLEDGE.md](PROJECT_KNOWLEDGE.md).

## Known limitations
- No self-registration or password recovery; one service centre; bookings up to 60 days ahead.
- Service overruns are not modelled.
- A completed job whose booked end is still in the future blocks deactivating its resources.
- No login rate limiting; expired sessions are not purged; appointment lists cap at 300.
- One global scheduling lock: right for one centre, not for many.
- Screen interactions were verified on local builds; the deployed site was checked through its API and page responses.
- The heatmap uses the current number of bays for past dates; availability history is not stored.
- Alternatives search a 10-day window only.
- `npm audit` reports findings in development tooling (Prisma CLI, Vitest).

## Rollback
Tags `pre-g4` and `g3-release-8a40ccf` mark earlier releases. The only later migration adds a nullable column, so earlier code runs against the current database.
