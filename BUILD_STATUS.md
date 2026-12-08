# Status, context and requirements ledger
T0 11:04 IST (assumed). Slice and first deploy by 11:37, mandatory by 12:14, freeze 12:24, submit 13:04.

Local DB: private cluster `.pgdata`, 127.0.0.1:5433, trust auth; databases slotsync, slotsync_ui, slotsync_test.
Start it: `& "C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe" -D .pgdata -o "-p 5433 -c listen_addresses=127.0.0.1" -l .pgdata/server.log start`
Tests: `npm run build`, then `npm test` (local DB running).
Neon project `slotsync` (Singapore) is migrated and seeded; cloud env is in `.env.neon` (ignored). This network has broken IPv6: run cloud DB commands as `node --env-file=.env.neon scripts/neon-ipv4.cjs "<cmd>"`.

## G2 checkpoint (11:46)
Deployed: https://slotsync-theta-khaki.vercel.app (code b08f8cc). Repo: https://github.com/gautamprabhu07/Slotsync (remote `origin`).
Frontend merged: login, dashboard, booking, manager day board. Evidence in PROJECT_KNOWLEDGE.md.
Redeploy: push, then `vercel deploy --prod --yes`.

## Ledger (BE / UI / Verified: blank = not done)
| Req | What | BE | UI | V |
|---|---|---|---|---|
| AC01-02 | login, logout, manager portal, protected routes | done | merged | API; prod |
| AC03-04 | add vehicle with validation; 6-service catalogue | done | merged | API |
| AC05-07 | real slots, booking, reference, ETA, price, allocation, review step | done | merged | API; prod booking |
| AC08-11 | no overlap, back-to-back, past/off-grid/after-close rejected, vehicle overlap | done | | API |
| AC12 | actual concurrent requests: exactly one wins | done | | API; Neon lock |
| AC13-14 | ownership and role enforcement | existing routes | | API |
| AC15-16 | 2h cancel rule; capacity released | | | |
| AC17-18 | lifecycle, no skips, history with actor, no check-in before service date | | | |
| AC19-20 | unavailable resources; deactivation guard | allocation only | | AC19 allocation |
| AC21 | 3 visualizations from DB | schedule data only | | |
| AC22-23 | persistence after restart; mobile and desktop | | | |
| AC24-25 | production build; public deployment | deployed | slice merged | AC24; AC25 slice only |
| §2.1 | customer dashboard: vehicles, upcoming, active, history, status, ETA, book CTA | data ready | | |
| §7.1 | tracking page: all listed fields incl. technician, remarks, eligibility | detail API | | |
| §8 | 8 metrics; search and filters; remarks; resource schedules and current job | search and filters | | |
| §12 | validation, errors, accessibility, maintainability | | | |
| §17 | README, .env.example, migrations, seed, tests and results, credentials, limitations | | | |
| §15 | 6-8 slide PPTX (python-pptx) and DOCX speaker notes with Q&A (python-docx), real screenshots | | | |
| §13/17 | public URL, GitHub URL, final SHA matching the deployment | | | |

## Assumptions
Open all seven days; booking horizon 60 days; one centre; registration and password recovery omitted (optional).

## Blockers (user)
None. Push and Vercel deployment authorized by the user.
Existing remote `slotsync` points at github.com/slok/sloth: do not push there.

## Next tasks
**Integration (main):** status, cancel, remarks, resources, analytics APIs; sample appointments for charts; redeploy.
**Frontend (ui/frontend, port 3001):** tokens and shell; /login; /book; /manager schedule board; /dashboard; /vehicles; /appointments/[id]; manager appointments, resources, analytics. Build against src/lib/contract.ts; run `git merge main` to pick up the APIs.
