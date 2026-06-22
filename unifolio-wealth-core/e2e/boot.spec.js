import { test, expect } from '@playwright/test';

/**
 * App boot smoke test — the app must load and mount without throwing
 * uncaught exceptions or logging console errors.
 *
 * A few error sources are out of scope for a smoke test and tolerated:
 *  - network failures for third-party data APIs (Yahoo, Supabase, Base44)
 *    which are unreachable / unauthenticated in the test environment.
 */
const TOLERATED_ERROR_PATTERNS = [
  /Failed to load resource/i,
  /net::ERR_/i,
  /ERR_NETWORK/i,
  /supabase/i,
  /base44/i,
  /yahoo|finance|query1/i,
  /favicon/i,
  /Failed to fetch/i,
  /401|403|404|429|500|502|503/,
];

function isTolerated(text) {
  return TOLERATED_ERROR_PATTERNS.some((re) => re.test(text));
}

test('app boots without console errors or page exceptions', async ({ page }) => {
  const consoleErrors = [];
  const pageErrors = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error' && !isTolerated(msg.text())) {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });

  // React must have mounted into #root.
  const root = page.locator('#root');
  await expect(root).not.toBeEmpty();

  // Give async boot work (auth probe, providers) a brief, bounded settle.
  await page.waitForLoadState('networkidle').catch(() => {});

  expect(
    pageErrors,
    `Uncaught page exceptions:\n${pageErrors.join('\n')}`,
  ).toEqual([]);
  expect(
    consoleErrors,
    `Unexpected console errors:\n${consoleErrors.join('\n')}`,
  ).toEqual([]);
});
