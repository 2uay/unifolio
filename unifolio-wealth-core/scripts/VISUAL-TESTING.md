# Visual UI testing — the "don't build UI blind" loop

`scripts/visual-tour.mjs` drives the real app in a headless browser so UI
work can be **verified visually and behaviourally**, not guessed at.

## What it does

1. Launches headless Chromium (Playwright).
2. Opens the app, enters **demo mode** (no login needed).
3. Visits every key page at **desktop (1440×900)** and **mobile (390×844)**.
4. Saves a full-page screenshot of each to `scripts/screenshots/`.
5. Records every **console error, page exception, and failed request**
   per page into `scripts/screenshots/report.json`.

## How to run

```bash
npm run dev            # in one shell — starts the Vite dev server
npm run ui:tour        # in another — tours localhost:5173

# …or point it at a deployed build:
UI_TOUR_URL=https://<vercel-preview-url> npm run ui:tour
```

## How an agent uses it

After any UI change, an agent should:

1. Run `npm run ui:tour`.
2. **Read the screenshots** in `scripts/screenshots/` (the Read tool renders
   PNGs) and critique them — layout, spacing, theme, responsiveness,
   empty/loading states.
3. **Read `report.json`** — every `console.error` / `pageerror` /
   `requestfailed` is a candidate bug.
4. Fix, re-run, compare. Repeat until the screenshots look right and the
   report is clean.

`scripts/screenshots/` is git-ignored — it is regenerated each run.
