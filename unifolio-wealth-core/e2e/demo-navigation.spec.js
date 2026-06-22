import { test, expect } from '@playwright/test';

/**
 * Demo-mode entry + primary navigation smoke coverage.
 *
 * "Continue without logging in" flips the app into demo mode and routes to
 * /holdings. Once inside, the sidebar `<nav>` exposes the core pages — we
 * walk a few of them and assert the route + a stable landmark per page.
 */

/** Enter demo mode from the Welcome page and land in the app shell. */
async function enterDemoMode(page) {
  await page.goto('/');
  await page
    .getByRole('button', { name: /Continue without logging in/i })
    .click();
  // enterDemoMode() navigates to /holdings.
  await expect(page).toHaveURL(/\/holdings$/);
  // The app shell (sidebar nav + main content) is now mounted.
  await expect(page.locator('main')).toBeVisible();
}

test('demo mode entry routes into the app shell', async ({ page }) => {
  await enterDemoMode(page);

  // Sidebar navigation is present with the core destinations.
  const nav = page.locator('nav').first();
  await expect(nav.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Holdings' })).toBeVisible();
});

test('primary navigation between core pages works', async ({ page }) => {
  await enterDemoMode(page);
  const nav = page.locator('nav').first();

  // Holdings -> Dashboard.
  await nav.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('main')).toBeVisible();

  // Dashboard -> Accounts.
  await nav.getByRole('link', { name: 'Accounts' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(page.locator('main')).toBeVisible();

  // Accounts -> Performance.
  await nav.getByRole('link', { name: 'Performance' }).click();
  await expect(page).toHaveURL(/\/performance$/);
  await expect(page.locator('main')).toBeVisible();

  // Performance -> Holdings (back to where we started).
  await nav.getByRole('link', { name: 'Holdings' }).click();
  await expect(page).toHaveURL(/\/holdings$/);
  await expect(page.locator('main')).toBeVisible();
});

test('insights page is reachable in demo mode', async ({ page }) => {
  // Demo mode is in-memory React state, so a full page reload would drop
  // it. We navigate via the sidebar (client-side routing) instead.
  await enterDemoMode(page);
  const nav = page.locator('nav').first();
  await nav.getByRole('link', { name: 'Insights' }).click();
  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.locator('main')).toBeVisible();
});
