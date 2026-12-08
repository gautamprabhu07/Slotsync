# SlotSync final release report
Audit on 8 Dec 2026, 13:56 to 14:08 IST. Feature freeze in force.

## Current release (9 Dec, after the deadline)
Application commit `9e371cb` (tag `release-9e371cb`), deployment `dpl_8r3oS2WFgiuhSGAFPDwNX7iXGBoA`: Google sign-in now creates a customer account on first use, authorised by the owner. Typecheck, build and 84 of 84 tests pass; live health 200. The owner then completed a real Google sign-in on the live site. The previous release follows.

Application commit `6dace88c27b89b0a2bb0fe431a0ac221620aeba9` (tag `release-6dace88`), deployment `dpl_2KhP55eNG9ZCUrhSpuwhdMRcn89p`: `fecca53` plus optional Google sign-in for existing accounts, authorised by the owner. Typecheck, build and 83 of 83 tests pass; live health 200 and Google accepts the sign-in redirect. A completed Google sign-in has not yet been verified.

## Post-deadline release: login intro (8 Dec, 15:18 IST)
Application commit `fecca53c895d248eff176b7d60dcc8812be5dee7` (tag `release-fecca53`), deployment `dpl_YK38XLE47eTf1QDVYi8fkFY7uUnK`. It is `a11fa79` plus a login intro animation (`a4b2908`, four frontend files), authorised by the owner despite the freeze.

Checked on this commit: typecheck, build, 73 of 73 tests, health 200; on the live `/login` the intro starts and clears itself, with no console errors. Not re-run: production smoke test, signed-in screens, acceptance ledger.

To undo: promote `dpl_BLK2Ls41242nqpfEv5W1XKYXSbVv` (`a11fa79`) in Vercel.

## Audited release
The rest of this report describes `a11fa79`.

| Item | Value |
|---|---|
| Application commit | `a11fa798c17c7295e1f724aa9b5df4d0607e6e31` (tag `release-a11fa79`) |
| Live URL | https://slotsync-theta-khaki.vercel.app |
| Repository | https://github.com/gautamprabhu07/Slotsync |
| Deployment | `dpl_BLK2Ls41242nqpfEv5W1XKYXSbVv`, production, Ready, created 13:47:16 IST |
| Database | Neon PostgreSQL, 6 of 6 migrations applied, schema up to date |
| Previous verified release | tag `g5-release-e85e8cf` |

Documentation commits made during the audit were not redeployed.

**Frontend wording commit:** `8fc2532` is a parent of the merge `a11fa79` (`git merge-base --is-ancestor 8fc2532 a11fa79` succeeds), so it is included.

**Deployed files:** compared by SHA-1 through the Vercel API. Of 123 uploaded files, 118 are the commit's files (116 identical, 2 differing only in line endings). The commit's `.env.example` and `.gitignore` are not uploaded. Five untracked local files were also uploaded: the PPTX, DOCX, a tool cache and two TypeScript build files. They are not served (the PPTX path returns 404), but they are in the project's private deployment source. No environment file was uploaded.

## Verification evidence
| Check | Result |
|---|---|
| Fresh clone of GitHub `main` at `a11fa79`, `npm ci`, new empty databases: migrate, seed, demo seed, build | passed after fix F1 |
| Full test suite in that clone | 73 of 73, 8 files |
| `scripts/smoke.mjs` on production at 13:48 | 53 of 53 |
| Unauthenticated production checks (this audit) | 23 of 23: 25 protected calls return 401; bad origin, content type, JSON and oversized input rejected; no stack traces; protected pages redirect; HTTPS enforced; env and source paths 404 |
| Limiter address trust on production | spoofed `x-real-ip` and `x-forwarded-for` gave 401 x5 then 429 |
| Secrets | none found in the pushed history or tracked files; Vercel holds `DATABASE_URL` and `DIRECT_URL` as secrets; code reads only these, `NODE_ENV` and `TEST_DATABASE_URL` |
| Browser, local build of `a11fa79` (this audit) | sign in and out, add vehicle, book to confirmation, manager schedule and analytics; 1440 px and 375 px, no sideways scroll on the pages measured, no console errors |
| Browser, frontend session, local | signed-in workflows including delays, exports, waitlist, feedback at 390, 1440 and 1920 px |
| Browser, production | public pages, health and redirects only |

## Acceptance ledger
S = in source, A = automated API test on final code, B = seen in a browser (local build), P = exercised on production through the API. Every criterion is S.

| AC | Criterion | A | B | P | Gap |
|---|---|---|---|---|---|
| 01 | Customer log in and out | yes | yes | login | logout not run on production |
| 02 | Manager portal | yes | yes | yes | |
| 03 | Register a vehicle | yes | yes | no | |
| 04 | Service catalogue | yes | yes | yes | |
| 05 | Slots reflect availability | yes | yes | yes | |
| 06 | Create appointment | yes | yes | yes | |
| 07 | Valid bay and technician | yes | yes | yes | |
| 08 | No overlapping resources | yes | no | earlier release | final release not re-raced on production |
| 09 | Back-to-back allowed | yes | no | no | |
| 10 | Past and off-grid rejected | yes | past only | no | |
| 11 | Beyond closing rejected | yes | no | no | |
| 12 | Concurrent capacity | yes | no | earlier release (`b33b860`) | booking code was refactored since; covered locally |
| 13 | No access to others' records | yes | no | yes (appointments, calendar, waitlist) | other customers' vehicles: local only |
| 14 | Customer blocked from manager actions | yes | no | yes | |
| 15 | Two-hour cancellation | yes | no | cancel only | refusal inside two hours: local only |
| 16 | Cancel releases capacity | yes | no | yes | |
| 17 | Full lifecycle | yes | frontend | yes | |
| 18 | Invalid transitions rejected | yes | no | partly (early check-in) | |
| 19 | Unavailable resources not booked | yes | frontend | no | |
| 20 | Deactivation guard | yes | frontend | yes | |
| 21 | Three visualizations from data | yes | yes | data via API | |
| 22 | History survives restart | yes (new server process) | no | yes (records kept across redeploys) | |
| 23 | Mobile and desktop | n/a | yes | no | signed-in screens on the deployed site and a physical phone not checked |
| 24 | Production build | yes | n/a | yes | |
| 25 | Deployed end-to-end | n/a | no | API yes | no signed-in browser run on production |

## Security and data integrity review
- **New endpoints:** each requires a session and role; owner-scoped reads and writes return 404 for others. Mutations require JSON and a matching origin.
- **Waitlist:** claim books and closes the entry in one transaction under the schedule lock; simultaneous claims give one booking; a forced failure rolls both back; a passed window cannot be claimed.
- **Delays:** compare-and-set on the estimate shown; only while checked in or in progress; reservation, price and availability unchanged.
- **Sessions:** random token, only its SHA-256 stored, HttpOnly, SameSite=Lax, Secure in production, 7 days, new token at sign-in.
- **Responses:** no password hashes or tokens; customers get `delayRisk: null`; customer names appear only to the owner and the manager.
- **CSV:** cells starting `=`, `+`, `-`, `@`, tab or newline are neutralised. Full-width look-alikes of these characters are not.

## Post-freeze fixes
| ID | Change | Retest |
|---|---|---|
| F1 | README: run `npx prisma generate` after creating `.env`. Without it `db:seed` fails with "Environment variable not found: DATABASE_URL". Documentation only. | fresh clone: migrate, generate, seed, demo seed, build all exit 0; 73 of 73 |

No application code changed.

## Known limitations
- **Defect, not fixed (not critical):** a waitlist entry whose window has passed stays stored as waiting and is hidden by the screen, so joining a later window for the same vehicle, service and day returns `WAITLIST_DUPLICATE`. Reproduced locally. It clears the next day.
- Delays warn the manager but move nothing; no notifications. A job running past its planned end does not block marking its bay or technician unavailable (the rule uses the scheduled end).
- Waitlist gives no priority; normal booking does not close an entry.
- Calendar file does not update after a change.
- Sign-in limiting is per network address; no multi-factor; expired sessions are not purged.
- No self-registration or password recovery; one centre; appointment lists cap at 300.
- Not checked: `.ics` in a calendar application, CSV in a spreadsheet program, physical phone, screen reader.
- `npm audit` reports findings in development tooling.

## Production test data
**Cleaned at 14:52 IST, with the owner's authorisation.** Deleted in one transaction: 21 appointments (78 history rows, 3 ratings) and 8 waitlist entries, all Asha Menon, all created by `scripts/smoke.mjs`. A backup is kept privately outside the repository.

| Evidence | References |
|---|---|
| Remark "Smoke test remark" (cancelled) | SS-EZEL6E, K87CZW, XEQF9P, AGMFJW, YWPM99, XCXG94, QZBK26, PKK6MW, 2MS27B, HSNTPF, 73UNL3, F9R8UY |
| Remark "Smoke test: part delayed" (completed) | SS-TDP6YC, 9N4BL9, YK239Q, 9YDSD9 |
| Linked to the smoke waitlist entries (cancelled) | SS-5S88FB, EACWB6, 4837K2, A62NZG |
| Logged by the first smoke run (confirmed, 9 Dec) | SS-QWNKTX |

Kept, with counts unchanged: 38 seeded appointments, SS-QEJC9V (origin not proven), users, vehicles, services, bays and technicians.

After cleanup: health 200 with 6 services; 39 appointments; last 7 days (2 to 8 Dec) 27 booked, 21 completed, 3 cancelled, ₹34,573, from the application's analytics function run against production; demo records SS-D1206A, D1208C, D1208F and D1210A in their expected states. No ratings remain until one is submitted.

## Demo scenarios (production)
Choose the name under "Demonstration accounts", then "Sign in". These change live data; run once.

| # | Who | Steps | Expect |
|---|---|---|---|
| 1 | Manager | Appointments, SS-D1208C, Revise completion time to a time after now and after 3:00 PM, give a reason, confirm | SS-D1208F listed at risk; banner on Schedule |
| 2 | Rohan | Open SS-D1208C | Delayed, both times, reason, history |
| 3 | Asha | SS-D1210A, Add to calendar | `.ics` downloads |
| 4 | Manager | Analytics, Next 7 days, Export CSV | CSV downloads |
| 5 | Rohan | Book, KA03HJ9090, Brake inspection, a date, Join the waitlist; then book an open time from My garage | New confirmed booking |
| 6 | Rohan | Service history, SS-D1206A, rate, send | Rating visible to the manager |

Seeded data is dated around 8 Dec. A longer walkthrough is in the frontend worktree: `mock2-ui/screenshots/DEMO.md`.

## Rollback
1. Vercel dashboard, Deployments: promote the earlier deployment, or from a clean checkout of `g5-release-e85e8cf` run `vercel deploy --prod`.
2. Do not reverse migrations: 0004 to 0006 only add columns and tables, which `e85e8cf` ignores. Rows created by newer features stay stored and are not shown by the old release.
3. A rollback was not rehearsed during this audit.

## Submission checklist
- [x] Public URL, repository, commit SHA (above)
- [x] Demo credentials, setup and usage (README)
- [x] `.env.example`, migrations, seeds, tests
- [x] Known limitations
- [x] PPTX, 8 slides, editable, rendered and inspected: `presentation/SlotSync.pptx`
- [x] DOCX speaker notes, 8 slide headings matching the deck: `presentation/SlotSync_Speaker_Notes.docx`. **Not visually previewed** (Word automation hangs on this machine)
- [ ] Attach the PPTX and DOCX: they are local only, not in the repository
- [ ] Open the DOCX once in Word
- [ ] Sign in on the live site, desktop and phone, as customer and manager
