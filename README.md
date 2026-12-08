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
- **Customer:** dashboard, vehicle registration, six-service catalogue, guided booking with real availability, tracking with history, remarks and revised completion time, rescheduling, cancellation, calendar download, waitlist, rating of completed work.
- **Manager:** daily schedule by bay or technician, appointment search and filters, status updates, remarks, cancellation, resource availability, analytics, weekly occupancy heatmap, delay estimates with knock-on warnings, CSV export, customer feedback on each job.
- **When a slot is gone:** up to three nearby free times are suggested (no AI service involved).

## Stack
Next.js 16 (App Router and Route Handlers), React 19, TypeScript, Tailwind CSS 4, Prisma 6, PostgreSQL, database-backed sessions, zod, Vitest. Hosted on Vercel with Neon PostgreSQL (Singapore).

## Run locally
Needs Node 20+ and PostgreSQL 15+ with permission to create the `btree_gist` extension.

```bash
npm install
cp .env.example .env        # set DATABASE_URL and DIRECT_URL
npx prisma generate         # again, now that .env exists (the seeds need it)
npm run db:migrate
npm run db:seed             # accounts, services, bays, technicians
npm run db:seed-demo        # optional fictional appointments around today
npm run dev
```

## Google sign-in (optional)
For verified Gmail or Google Workspace addresses. A first sign-in **creates a customer account** (Google name and email, no password); an existing account keeps its role. While the Google app is in "Testing", only its listed test users can get in. The demo `@slotsync.test` accounts cannot use it.
1. Google Cloud Console, APIs and Services, Credentials: create an OAuth client ID of type "Web application".
2. Add redirect URIs `http://localhost:3000/api/auth/google/callback` and `https://<your-domain>/api/auth/google/callback`.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` (and in the host's environment settings).
4. In "Testing", add your address under Audience, Test users.

## Tests
Tests run over real HTTP against the production build and a disposable database whose name must end in `_test` (it is truncated).

```bash
npm run build
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/slotsync_test npm test
```

In PowerShell set `$env:TEST_DATABASE_URL` first, then run `npm test`.

| Check | Result |
|---|---|
| `npm test` | 73 of 73 pass |
| Two simultaneous requests for the last bay, 5 rounds | one 201 and one 409 every round |
| Ten simultaneous requests for one slot | 3 booked, 7 rejected |
| Booking against deactivation, 12 rounds | both outcomes seen, never both succeeding |
| `node scripts/smoke.mjs <url>` on production | 53 of 53 checks pass |
| `scripts/prod-concurrency.cjs` on an earlier production release, `b33b860` (temporary fixtures, removed after) | 3 races: one 201 and one 409 each; burst of 10 booked 3 |
| `node scripts/check-db.cjs` on Neon | constraints present, overlap rejected, lock serialises |

## Scheduling rules
- Open 09:00 to 18:00 Asia/Kolkata, every day. Starts every 15 minutes. 3 bays, 4 technicians.
- Intervals are half-open `[start, end)`, so back-to-back jobs are allowed.
- Booking, cancellation and resource changes run under one PostgreSQL transaction advisory lock.
- GiST exclusion constraints independently forbid overlapping bay, technician or vehicle rows (cancelled rows excluded).
- The server decides duration, price and allocation. Among active technicians free for the whole interval it picks the one with the fewest non-cancelled reserved minutes on that IST date, ties by lowest id; bays follow the same rule. This is read inside the scheduling lock. Rescheduling applies the same technician rule, not counting the moved booking, and keeps the bay when it is still free.
- Lifecycle: Confirmed → Checked in → In progress → Ready for pickup → Completed. Confirmed → Cancelled.
- Customers cancel with at least two hours' notice; managers must give a reason.

## Enhancements
- **Rescheduling:** own confirmed bookings, at least two hours before the original start. Same lock and rules as booking, ignoring the booking's own reservation. Reference, vehicle, service, duration and price are kept; the move and its audit record commit together or not at all.
- **Alternative slots:** the three free starts closest to the requested time (ties go earlier), searched from 2 days before to 7 days after with one read of that window. Suggestions are revalidated on confirmation.
- **Occupancy heatmap:** non-cancelled reserved minutes overlapping each IST hour, divided by 60 x number of bays, for up to 7 days. It shows booked capacity, not market demand.

## After booking
- **Delays:** while a job is checked in or in progress, a manager sets a revised completion time with a mandatory reason; actor and time are kept. The planned reservation, price and availability do not change. If the revised time runs into a later booking on the same bay or technician, the manager sees a warning. It is a risk signal: nothing is moved automatically and the later customer is not notified.
- **Calendar:** the owner downloads a confirmed appointment as .ics (UTC times, UID stable across rescheduling). It is a file, not a subscription: after a change, import it again.
- **CSV:** manager only, up to 62 days by start date, including cancelled rows. Text that a spreadsheet would run as a formula is prefixed with an apostrophe.
- **Waitlist:** one waiting entry per vehicle, service and date, at most 10 per customer. Free times are computed when the customer looks, by the booking engine. Nothing is held and waiting gives no priority. Claiming books and closes the entry in one transaction under the scheduling lock; a failed claim leaves it waiting.
- **Feedback:** one 1 to 5 rating with an optional comment per completed appointment, by its owner.

## Analytics definitions
- Revenue: booked price of non-cancelled appointments scheduled in the period (not payments).
- Volume: non-cancelled appointments per IST day.
- Utilization: reserved minutes / (540 × days) per bay or technician.

## Security
Server-side role and ownership checks; another customer's record returns 404. Passwords hashed with bcrypt. Session tokens stored only as SHA-256 hashes in an HttpOnly, SameSite=Lax cookie (Secure in production). Mutations require JSON and a matching origin. Inputs validated with zod.

### Sign-in rate limiting
Counters live in PostgreSQL, so all server instances share them. Each attempt is counted by one atomic upsert before the password is checked.

| Key (stored as SHA-256) | Limit per 15-minute window | On successful sign-in |
|---|---|---|
| email + client address | 5 attempts | cleared |
| client address, all emails | 30 failed attempts | that attempt is not counted |

Over a limit the API returns 429 `RATE_LIMITED` with `Retry-After` in seconds. Unknown and real emails behave the same. Expired rows are deleted on the next sign-in attempt. There is no email-only lock, so nobody can lock a demo account from elsewhere.

Limits: guessing spread over many addresses is not stopped; people behind one shared address share the 30 failures; windows are fixed, so a burst can straddle two; after 5 wrong passwords the right one also waits, from that address. The client address comes from headers Vercel sets; another host must set them from a trusted proxy.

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
- Self-registration is through Google only; no password sign-up or recovery; one service centre; bookings up to 60 days ahead.
- Delays are estimates only: reservations are not moved, and there are no notifications (customer pages refresh to show changes).
- A completed job whose booked end is still in the future blocks deactivating its resources.
- Sign-in limiting is per address (see Security); there is no multi-factor sign-in. Expired sessions are not purged; appointment lists cap at 300.
- One global scheduling lock: right for one centre, not for many.
- The waitlist is checked when the customer opens it; no one is told when a slot frees up.
- An entry whose window has passed still blocks rejoining that vehicle, service and date until the next day.
- Booking normally through the booking screen does not close a matching waitlist entry.
- Screen interactions were verified on local builds; the deployed site was checked through its API and page responses.
- The heatmap uses the current number of bays for past dates; availability history is not stored.
- Alternatives search a 10-day window only.
- `npm audit` reports findings in development tooling (Prisma CLI, Vitest).

## Release report
Acceptance ledger, evidence, demo scenarios and rollback: [FINAL_RELEASE_REPORT.md](FINAL_RELEASE_REPORT.md).

## Rollback
Tags `g5-release-e85e8cf`, `pre-g5`, `pre-g4` and `g3-release-8a40ccf` mark earlier releases. Later migrations only add nullable columns and new tables, so earlier code runs against the current database.
