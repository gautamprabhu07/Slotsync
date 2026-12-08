# Status, context and requirements ledger
T0 11:04 IST (assumed). Slice and first deploy by 11:37, mandatory by 12:14, freeze 12:24, submit 13:04.

Local DB: private cluster `.pgdata`, 127.0.0.1:5433, trust auth; databases slotsync, slotsync_ui, slotsync_test.
Start it: `& "C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe" -D .pgdata -o "-p 5433 -c listen_addresses=127.0.0.1" -l .pgdata/server.log start`
Tests: `npm run build`, then `npm test` (local DB running).
Neon project `slotsync` (Singapore) is migrated and seeded; cloud env is in `.env.neon` (ignored). This network has broken IPv6: run cloud DB commands as `node --env-file=.env.neon scripts/neon-ipv4.cjs "<cmd>"`.

## G3 checkpoint (12:12)
Deployed: https://slotsync-theta-khaki.vercel.app (code 8a40ccf). Repo: https://github.com/gautamprabhu07/Slotsync (remote `origin`).
All mandatory APIs and screens (ui/frontend 8a40ccf) are merged. Production smoke 19/19, local tests 30/30.
Redeploy: push, then `vercel deploy --prod --yes`. Demo data: `npm run db:seed-demo` (idempotent, dates relative to today).

## G4 checkpoint (12:36)
Deadline extended to 14:04; new features stop at 13:10. Deployed afc4b95: rescheduling, alternative slots, occupancy heatmap. Tests 43/43, production smoke 28/28, screens verified locally by the frontend session. Checkpoint tag `pre-g4` = b33b860.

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
| AC17-18 | lifecycle and invalid transitions | done | merged | T U |
| AC19-20 | unavailable resources; deactivation guard | done | merged | T P U |
| AC21 | 3 visualizations from DB | done | merged | T U |
| AC22 | persistence after restart | done | n/a | T |
| AC23 | mobile and desktop | n/a | merged | U (390px and desktop, local) |
| AC24 | production build | done | done | T |
| AC25 | deployed end-to-end | done | merged | P (API); screens local only |
| §2.1, §7.1, §8 | dashboard, tracking, manager portal | done | merged | U |
| §17 | README, limitations, env example, migrations, seed, tests | done | n/a | in repo |
| §15 | PPTX (8 slides) and DOCX speaker notes in presentation/ (local, not pushed) | done | n/a | slides rendered; notes not rendered |
| submission | URL and repo exist; final SHA to match deployment | | | |

## Assumptions
Open all seven days; booking horizon 60 days; one centre; registration and password recovery omitted (optional).

## Blockers (user)
None. Push and Vercel deployment authorized by the user.
Existing remote `slotsync` points at github.com/slok/sloth: do not push there.

## G5 checkpoint (13:00 IST)
Login throttling and workload rule on reschedule: done. 53/53 tests; production smoke 33/33. Calendar export skipped. Feature freeze 13:10.

## G6 checkpoint (13:40 IST; deadline extended to 15:04)
Delays, ICS and CSV exports, waitlist, feedback: done, screens merged and deployed (080d876). 73/73 tests; production smoke 53/53 at 13:42. Feature freeze 14:00.

## Release audit (14:08 IST)
Release a11fa79 audited: see FINAL_RELEASE_REPORT.md. No code changes; README setup step fixed.

Production test data cleaned at 14:52 IST.

Login intro shipped at 15:18 IST (fecca53, tag release-fecca53), owner authorised.

## Next tasks
Owner: check signed-in screens on production; open the DOCX; attach PPTX and DOCX; submit.
