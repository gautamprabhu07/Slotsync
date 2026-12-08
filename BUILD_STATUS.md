 build passes |undefined AC24 ||undefined AC19 ||undefined API ||undefined API + Neon lock ||undefined API ||undefined API ||undefined API ||undefined API || Req | What | BE | UI | V |
|---|---|---|---|---|
| AC01-02 | login, logout, manager portal, protected routes | | | |
| AC03-04 | add vehicle with validation; 6-service catalogue | | | |
| AC05-07 | real slots, booking, reference, ETA, price, allocation, review step | | | |
| AC08-11 | no overlap, back-to-back, past/off-grid/after-close rejected, vehicle overlap | | | |
| AC12 | actual concurrent requests: exactly one wins | | | |
| AC13-14 | ownership and role enforcement | | | |
| AC15-16 | 2h cancel rule; capacity released | | | |
| AC17-18 | lifecycle, no skips, history with actor, no check-in before service date | | | |
| AC19-20 | unavailable resources; deactivation guard | | | |
| AC21 | 3 visualizations from DB | | | |
| AC22-23 | persistence after restart; mobile and desktop | | | |
| AC24-25 | production build; public deployment | | | |
| §2.1 | customer dashboard: vehicles, upcoming, active, history, status, ETA, book CTA | | | |
| §7.1 | tracking page: all listed fields incl. technician, remarks, eligibility | | | |
| §8 | 8 metrics; search and filters; remarks; resource schedules and current job | | | |
| §12 | validation, errors, accessibility, maintainability | | | |
| §17 | README, .env.example, migrations, seed, tests and results, credentials, limitations | | | |
| §15 | 6-8 slide PPTX (python-pptx) and DOCX speaker notes with Q&A (python-docx), real screenshots | | | |
| §13/17 | public URL, GitHub URL, final SHA matching the deployment | | | |

## Assumptions
Open all seven days; booking horizon 60 days; one centre; registration and password recovery omitted (optional).

## Blockers (user)
1. `vercel login`. 2. Neon database URLs. 3. Authorize push to gautamprabhu07/Slotsync (exists, empty, public).
Existing remote `slotsync` points at github.com/slok/sloth: do not push there.

Neon project `slotsync` (Singapore) migrated and seeded 11:25. Cloud env is in `.env.neon` (ignored). This network has broken IPv6: run cloud DB commands as `node --env-file=.env.neon scripts/neon-ipv4.cjs "<cmd>"`.

## G2 checkpoint (11:37)
Booking-to-manager slice works at API level; see PROJECT_KNOWLEDGE.md. Tests: `npm run build` then `npm test` (local DB running).
Not started: frontend session commits, deployment (awaiting authorization).

## Next tasks
**Integration (main):** status, cancel, remarks, resources, analytics APIs; sample appointments for charts; deploy.
**Frontend (ui/frontend, port 3001):** tokens and shell; /login; /book; /manager schedule board; /dashboard; /vehicles; /appointments/[id]; manager appointments, resources, analytics. Build against src/lib/contract.ts; run `git merge main` to pick up the APIs.
