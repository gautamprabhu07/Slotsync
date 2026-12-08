# Status, context and requirements ledger
T0 11:04 IST (assumed). Slice and first deploy by 11:37, mandatory by 12:14, freeze 12:24, submit 13:04.

Local DB: private cluster `.pgdata`, 127.0.0.1:5433, trust auth; databases slotsync, slotsync_ui, slotsync_test.
Start it: `& "C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe" -D .pgdata -o "-p 5433 -c listen_addresses=127.0.0.1" -l .pgdata/server.log start`
Tests: `npm run build`, then `npm test` (local DB running).
Neon project `slotsync` (Singapore) is migrated and seeded; cloud env is in `.env.neon` (ignored). This network has broken IPv6: run cloud DB commands as `node --env-file=.env.neon scripts/neon-ipv4.cjs "<cmd>"`.

## G3 checkpoint (12:12)
Deployed: https://slotsync-theta-khaki.vercel.app (code 7e88eb7). Repo: https://github.com/gautamprabhu07/Slotsync (remote `origin`).
All mandatory APIs and screens (ui/frontend 2502d35) are merged. Production smoke 19/19, local tests 30/30.
Redeploy: push, then `vercel deploy --prod --yes`. Demo data: `npm run db:seed-demo` (idempotent, dates relative to today).

## Ledger (V: T = local HTTP test, P = production smoke, U = screen checked by the frontend session locally)
| Req | What | BE | UI | V |
|---|---|---|---|---|
| AC01-02 | login, logout, manager portal, protected routes | done | merged | T P U |
| AC03-04 | add vehicle with validation; 6-service catalogue | done | merged | T U |
| AC05-07 | real slots, booking, reference, ETA, price, allocation | done | merged | T P U |
| AC08-11 | overlap, back-to-back, invalid times | done | merged | T |
| AC12 | simultaneous requests | done | n/a | T (local) |
| AC13-14 | ownership and role enforcement | done | merged | T P |
| AC15-16 | 2h cancel rule; capacity released | done | merged | T P |
| AC17-18 | lifecycle and invalid transitions | done | merged | T; screen pending |
| AC19-20 | unavailable resources; deactivation guard | done | merged | T P; screen pending |
| AC21 | 3 visualizations from DB | done | merged | T (values); screen pending |
| AC22 | persistence after restart | done | n/a | T |
| AC23 | mobile and desktop | n/a | merged | pending |
| AC24 | production build | done | done | T |
| AC25 | deployed end-to-end | done | merged | P (API); screen pending |
| §2.1, §7.1, §8 | dashboard, tracking, manager portal | done | merged | screen pending in part |
| §17 | README, limitations (env example, migrations, seed, tests exist) | | | |
| §15 | PPTX and DOCX | | | |
| submission | URL and repo exist; final SHA to match deployment | | | |

## Assumptions
Open all seven days; booking horizon 60 days; one centre; registration and password recovery omitted (optional).

## Blockers (user)
None. Push and Vercel deployment authorized by the user.
Existing remote `slotsync` points at github.com/slok/sloth: do not push there.

## Next tasks
Screen verification and fixes (freeze 12:24), README, PPTX, DOCX, final redeploy and SHA.
