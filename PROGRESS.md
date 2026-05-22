# Unifolio — Autonomous Loop Progress Log

Recorded history of the autonomous task loop. Each `/next-task` run appends an
entry here and reads this file first — so every run builds on prior work and
decisions. This is the loop's recursive memory.

The loop works on the persistent `claude/autodev` branch (cumulative — each run
builds on the last) and keeps one open draft PR `claude/autodev → main` as the
always-current, deployable state. The owner merges that PR to deploy.

---

## Phase 1 — initial batch (separate per-task PRs, pre-cumulative model)

These shipped as individual draft PRs before the loop became cumulative. Merge
them into `main` (a review session), or the cumulative loop will absorb them
once they are on `main`:

- PR #15 — README · PR #16 — `.env.example`
- PR #17 — T15: Base44 fully removed (+ 2 dead pages)
- PR #18 — T01: Vitest + holdings-math test suite
- PR #19 — T00: security currency mislabeling fixed
- PR #20 — T02: tax / FX / ETF-X-Ray engine tests (79)
- PR #21 — T00b: duplicate `currency` key fixed
- PR #22 — T00c: Wealthsimple currency-map gap closed
- PR #23 — V1: new "Liquid Glass" default theme + theme-system overhaul
- PR #24 — D1: functional debugging sweep (+ `docs/BUG-AUDIT.md`, 10 findings)
- PR #25 — D2: Playwright E2E smoke tests
- PR #26 — D3: MFA bypass fixed (AAL2 gate)
- PR #27 — V2: hyperclean UI polish — shell + primitives
- PR #28 — T03: calc-engine audit (+ `docs/CALC-AUDIT.md`, 13 findings)
- PR #29 — D4: Plaid initial sync now imports transactions
- PR #30 — C1: tax-engine cross-currency summing fixed
- PR #31 — C2: Canadian / dotted tickers included in realized P/L
- PR #32 — V3: hyperclean UI polish — data surfaces
- in flight at handoff: V4 (UI review pass), C3 (remaining calc-audit fixes)

Currency mislabeling was fixed at all three sources (#19, #21, #22). The UI
overhaul is a stacked chain V1 → V2 → V3 → V4 — merge those in order.

## Phase 2 — cumulative loop (`claude/autodev`)

_Each `/next-task` run appends its entry below, newest last._
