import { test, expect } from '@playwright/test';

/**
 * Welcome / sign-in page smoke coverage.
 *
 * When unauthenticated and not in demo mode the app renders the Welcome
 * page in place of any route, so we only need to visit `/`.
 */

test.describe('Welcome / sign-in page', () => {
  test('renders the sign-in card and its controls', async ({ page }) => {
    await page.goto('/');

    // The sign-in form (email + password) renders on the default tab.
    await expect(page.getByPlaceholder('Email address')).toBeVisible();
    await expect(page.getByPlaceholder('Password')).toBeVisible();

    // The submit button inside the form.
    await expect(
      page.locator('form').getByRole('button', { name: 'Sign In' }),
    ).toBeVisible();

    // The demo-mode entry point is offered.
    await expect(
      page.getByRole('button', { name: /Continue without logging in/i }),
    ).toBeVisible();
  });

  test('can switch to the Create Account tab', async ({ page }) => {
    await page.goto('/');

    // The auth tab buttons live above the form; pick the tab, not a
    // form submit button. "Create Account" is unique to the tab here
    // until the tab is active, so click the first match.
    await page
      .getByRole('button', { name: 'Create Account' })
      .first()
      .click();

    await expect(page.getByPlaceholder('Full name')).toBeVisible();
    await expect(
      page.getByPlaceholder('Password (min 6 characters)'),
    ).toBeVisible();
  });
});
