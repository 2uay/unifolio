---
description: Complete one backlog task cumulatively on the persistent claude/autodev branch, recording progress
---

Complete exactly ONE task from the backlog, building on all prior work, then stop.

This loop is RECURSIVE. Every run works on the persistent `claude/autodev`
branch — which carries all accumulated work — and records what it did in
`PROGRESS.md`. Each run builds on the last; it never restarts from scratch.

## Steps

1. **Sync the cumulative branch.** `git fetch origin`. Check out `claude/autodev`
   — if it does not exist, create it from `origin/main`. Merge `origin/main`
   into it so it absorbs anything the owner has merged since. Resolve any
   conflict conservatively (prefer keeping the app building).

2. **Load memory.** Read `BACKLOG.md` and `PROGRESS.md` at the repo root.
   `PROGRESS.md` is the recorded history of every prior run — read it so you
   build on past work and decisions instead of repeating or undoing them.

3. **Pick the task.** Find the FIRST unchecked `[ ]`, non-`🚧 BLOCKED` task in
   `BACKLOG.md`.
   - If one exists, continue to step 4.
   - If NONE exists, do a **replenish pass**: review `docs/BUG-AUDIT.md`,
     `docs/CALC-AUDIT.md`, `docs/IMPROVEMENTS.md` and the codebase for genuine,
     high-value improvements aligned with Unifolio's direction — an institution-
     grade fintech product: correctness, reliability, security, performance, UX
     polish, and new user-facing value. Append 4-6 concrete, well-scoped `[ ]`
     tasks to `BACKLOG.md` (real work, never filler). Commit `BACKLOG.md` to
     `claude/autodev`, push, output `Backlog replenished`, and STOP. The next
     run executes them — so there are always next tasks.

4. **Prepare deps.** If `unifolio-wealth-core/node_modules` is missing, run
   `npm install` there.

5. **Do the task — only that task.** Stay strictly in scope. You are working
   directly on `claude/autodev`, on top of all prior accumulated work.

6. **Verify.** In `unifolio-wealth-core/`: `npm run build` MUST succeed; no NEW
   lint errors versus the branch baseline; `npm run test` must pass if a `test`
   script exists.
   - If you CANNOT make it pass: `git reset --hard` to discard your changes so
     `claude/autodev` stays green for the next run, mark the task `[~]` in
     `BACKLOG.md` with a one-line reason, commit that, push, and STOP.

7. **Record the update.** Append a dated entry to `PROGRESS.md`: the task id +
   title, what changed (files + concise summary), and any decision a future run
   must know. This is the loop's recursive memory — keep it accurate and tight.

8. **Commit cumulatively.** Mark the task `[x]` in `BACKLOG.md`. Commit
   everything (code + `BACKLOG.md` + `PROGRESS.md`) to `claude/autodev` with a
   clear message. Push `claude/autodev`.

9. **Keep one open PR.** Ensure exactly one open draft PR exists from
   `claude/autodev` to `main`, titled `[autodev] Cumulative release`. Create it
   if missing; otherwise leave it (it auto-updates). This single PR is always
   the full, current, deployable state — the owner's one-click deploy.

## Hard rules

- Work on `claude/autodev` only. NEVER commit to `main`. NEVER merge the PR.
- One task per run. Keep `claude/autodev` building — never push a broken build.
- A skipped `[~]` task is better than a bad change or a broken branch.
- Never touch secrets, payments, or auth logic destructively without flagging.
- `PROGRESS.md` is the loop's memory — always read it first, always append.
