#!/usr/bin/env node
// ============================================================
// Visual UI tour — the "look, don't build blind" loop.
//
// Drives the Unifolio app in a real headless browser (demo mode, no
// login needed), screenshots every key page at desktop + mobile sizes,
// and records console errors / page exceptions / failed requests.
//
// Run it, then review scripts/screenshots/*.png and report.json — that
// is how an agent verifies UI work visually instead of guessing.
//
// Usage:
//   node scripts/visual-tour.mjs [baseUrl]
//   npm run ui:tour
//
// baseUrl defaults to the Vite dev server, or the UI_TOUR_URL env var.
// Point it at a Vercel preview URL to tour the deployed build.
// ============================================================
import { chromium } from 'playwright';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const BASE = (process.argv[2] || process.env.UI_TOUR_URL || 'http://localhost:5173').replace(/\/$/, '');
const OUT = path.join(process.cwd(), 'scripts', 'screenshots');

// [routePath, screenshot-name]. '/' is the signed-out Welcome screen;
// the rest are toured in demo mode.
const ROUTES = [
  ['/holdings',     '01-holdings'],
  ['/accounts',     '02-accounts'],
  ['/performance',  '03-performance'],
  ['/transactions', '04-transactions'],
  ['/insights',     '05-insights'],
  ['/import',       '06-import'],
  ['/tax',          '07-tax-report'],
  ['/optimize',     '08-tax-optimizer'],
  ['/harvest',      '09-harvest'],
  ['/behavioral',   '10-behavioral'],
  ['/learn',        '11-learn'],
  ['/community',    '12-community'],
  ['/instructions', '13-instructions'],
  ['/privacy',      '14-privacy'],
  ['/settings',     '15-settings'],
  ['/plans',        '16-plans'],
];

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile',  width: 390,  height: 844 },
];

async function run() {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const browser = await chromium.launch();
  const report = [];

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();

    // Per-page issue accumulator — reassigned after every screenshot. The
    // listeners close over the `issues` binding, so they always push into
    // the current array.
    let issues = [];
    page.on('console', (msg) => { if (msg.type() === 'error') issues.push({ kind: 'console.error', text: trim(msg.text()) }); });
    page.on('pageerror', (err) => issues.push({ kind: 'pageerror', text: trim(String(err?.message || err)) }));
    page.on('requestfailed', (req) => {
      const u = req.url();
      if (u.startsWith(BASE)) issues.push({ kind: 'requestfailed', text: `${req.failure()?.errorText || 'failed'} ${u}` });
    });
    page.on('response', (resp) => {
      const s = resp.status();
      if (s >= 400) issues.push({ kind: `http-${s}`, text: `${s} ${resp.url()}` });
    });

    // 1. Welcome screen (signed out).
    await safeGoto(page, BASE + '/');
    await page.waitForTimeout(1800);
    issues = record(report, vp.name, '/', await shoot(page, `${vp.name}-00-welcome`), issues);

    // 2. Enter demo mode (React state — survives only client-side nav).
    let inDemo = false;
    try {
      await page.click('button:has-text("Continue without logging in")', { timeout: 8000 });
      await page.waitForTimeout(3000);
      inDemo = true;
    } catch (e) {
      report.push({ viewport: vp.name, route: '(demo entry)', screenshot: null,
        issues: [{ kind: 'fatal', text: 'Could not enter demo mode: ' + trim(e.message) }] });
    }

    // 3. Tour in-app routes via client-side navigation (a full reload
    //    would drop demo state).
    if (inDemo) {
      for (const [route, name] of ROUTES) {
        await page.evaluate((r) => {
          window.history.pushState({}, '', r);
          window.dispatchEvent(new PopStateEvent('popstate'));
        }, route);
        await page.waitForTimeout(2000);
        issues = record(report, vp.name, route, await shoot(page, `${vp.name}-${name}`), issues);
      }
    }

    await context.close();
  }

  await browser.close();

  const totalIssues = report.reduce((n, r) => n + r.issues.length, 0);
  await writeFile(
    path.join(OUT, 'report.json'),
    JSON.stringify({ base: BASE, generatedAt: new Date().toISOString(), totalIssues, pages: report }, null, 2),
  );

  console.log(`\nVisual tour complete — ${report.length} captures, ${totalIssues} issue(s).`);
  console.log(`Screenshots + report.json → ${OUT}`);
  for (const r of report) {
    if (r.issues.length) {
      console.log(`\n  ⚠ ${r.viewport} ${r.route}`);
      for (const i of r.issues) console.log(`     [${i.kind}] ${i.text}`);
    }
  }
}

function trim(s) { return String(s || '').slice(0, 400); }

async function safeGoto(page, url) {
  try { await page.goto(url, { waitUntil: 'networkidle', timeout: 15000 }); }
  catch {
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 }); }
    catch { /* a blank screenshot will make the failure obvious */ }
  }
}

async function shoot(page, name) {
  try {
    await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true });
    return name + '.png';
  } catch {
    return null;
  }
}

function record(report, viewport, route, screenshot, issues) {
  report.push({ viewport, route, screenshot, issues });
  return [];
}

run().catch((err) => { console.error('Visual tour failed:', err); process.exit(1); });
