---
description: Complete the single highest-priority task from BACKLOG.md as its own draft PR
---

Complete exactly ONE task from the autonomous backlog, then stop.

## Steps

1. **Pick the task.** Read `BACKLOG.md` at the repo root. Find the FIRST task
   that is unchecked `[ ]` and is NOT marked `🚧 BLOCKED`.
   - If one exists, continue to step 2.
   - If NONE exists, do a **replenish pass** instead, so the loop never idles:
     review `docs/BUG-AUDIT.md`, `docs/CALC-AUDIT.md`, and `docs/IMPROVEMENTS.md`
     (if present) for findings not yet turned into tasks, and scan the codebase
     for genuine, high-value improvements aligned with Unifolio's direction —
     an institution-grade fintech product: correctness, reliability, security,
     performance, UX polish, and new user-facing value. Append 4-6 concrete,
     well-scoped `[ ]` tasks to `BACKLOG.md` (real, specific work — never
     filler), plus one fresh `INT` integration task at the very end. Commit
     `BACKLOG.md` to `main`, output `Backlog replenished`, and STOP — the next
     run executes the new tasks.

2. **Start clean.** `git checkout main && git pull`. Then create a branch named
   `claude/auto/<task-id>-<short-slug>` (e.g. `claude/auto/t01-vitest`).

3. **Prepare deps.** If `unifolio-wealth-core/node_modules` is missing, run
   `npm install` there first.

4. **Do the task — only that task.** Stay strictly in scope. No drive-by
   refactors, no unrelated cleanup, no scope creep. Fix only what the task
   names; pre-existing lint/type noise elsewhere is out of scope.

5. **Verify.** In `unifolio-wealth-core/`:
   - `npm run build` MUST succeed. This is the hard gate.
   - Run `npm run lint`. Your change must not introduce NEW errors versus
     `main` (the repo may already have warnings — not yours to fix here).
   - If a `test` script exists, `npm run test` must pass.
   If you cannot clear these, go to step 8.

6. **Self-review.** Have the `review` sub-agent critique your diff and address
   every blocking finding. If the task touches money math, tax logic, metrics,
   or data correctness, also run the `qa` sub-agent.

7. **Open a draft PR.** Commit, push with `-u origin <branch>`, and open a
   **draft** PR titled `[auto] <task-id>: <summary>`. In the body, state what
   you did, what you verified (build/lint/test/agents), and anything the human
   should check before merging. Then mark the task `[x]` in `BACKLOG.md` and
   commit that one-line change directly to `main`.

8. **If you cannot finish confidently** — the task is ambiguous, needs a human
   decision, needs credentials, or would require a risky change — do NOT force
   it. Discard the branch's changes, change the task's `[ ]` to `[~]` in
   `BACKLOG.md` with a one-line reason, commit that to `main`, and stop.

## Hard rules

- Draft PRs only. NEVER merge to main. NEVER force-push.
- One task per run. Stop after one — do not chain into the next.
- `npm run build` must succeed before any PR is opened.
- A skipped `[~]` task is always better than a bad change.
- Never touch secrets, payments, or auth logic without flagging for a human.
- The `[x]`/`[~]` bookkeeping commit goes to `main`; the task's code stays in
  its draft PR, unmerged.
