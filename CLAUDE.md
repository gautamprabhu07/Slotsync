# SlotSync: 120-minute buildathon
Read BUILD_STATUS.md, CONTRACT.md, DESIGN.md. Requirements: ps2.txt (untracked, in the primary checkout `../mock2`).

## Stack
Next.js 16 App Router, TypeScript, Tailwind 4 (CSS-first, no tailwind.config), Prisma 6, PostgreSQL 17, DB sessions, Vitest. Icons: lucide-react. Charts: hand-built SVG/CSS.

## Ownership (do not edit the other side's paths)
- **Integration (`main`):** prisma/, src/lib/, src/app/api/, tests/, package*.json, root config, *.md, deployment.
- **Frontend (`ui/frontend`):** src/app/** except src/app/api/, src/components/, public/. Need a dependency or contract change? Report it; don't make it.

## Rules
- Business time is Asia/Kolkata via src/lib/time.ts. Never use browser-local time for business dates.
- Server owns duration, price, allocation, authorization. UI calls src/lib/api-client.ts only.
- Protect portal layouts with `requirePageUser(role)` from src/lib/auth.ts.
- No mocked or hardcoded core data. Fictional names only. Never commit .env.
- Commit small, working increments. No push or deploy without the user's authorization.
