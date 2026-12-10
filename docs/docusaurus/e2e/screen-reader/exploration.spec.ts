import { test, expect, type Page } from '@playwright/test';
import { openSearchWidget, waitForHydration } from '../_helpers/a11yInvariants';
import { FIRST_CATEGORY } from '../_helpers/sidebar';

// Screen-reader exploration flows: the semantics a screen reader consumes from
// the accessibility tree (landmarks, heading outline, names, live regions, and
// the APG menu and combobox patterns). Spoken-output verification with real
// assistive technology is out of scope for this per-PR suite.

async function headingLevels(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((h) => Number(h.tagName.charAt(1))),
  );
}

test.describe('Screen-reader exploration: landmark and heading walk', () => {
  for (const path of ['/edge-ai/', FIRST_CATEGORY.landingRoute]) {
    test(`${path} exposes one set of landmarks and a non-skipping heading outline`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);

      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await expect(page.getByRole('banner')).toHaveCount(1);
      await expect(page.getByRole('banner')).toHaveAccessibleName('Edge AI documentation header');
      expect(await page.getByRole('navigation').count()).toBeGreaterThanOrEqual(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

      const levels = await headingLevels(page);
      expect(levels.length).toBeGreaterThan(0);
      for (let i = 1; i < levels.length; i += 1) {
        expect(levels[i] - levels[i - 1], `heading outline ${levels.join(',')}`).toBeLessThanOrEqual(1);
      }
    });
  }
});

test.describe('Screen-reader exploration: search combobox', () => {
  test('typing a query announces a result count and exposes a keyboard-reachable "See all results"', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const searchInput = page.locator('.navbar__search-input').first();
    await expect(searchInput).toBeVisible();
    // At rest the widget owns no popup, so it must not claim to be a combobox.
    await expect(searchInput).not.toHaveAttribute('role', 'combobox');
    await expect(searchInput).toHaveAccessibleName(/search/i);

    await openSearchWidget(page);
    await searchInput.fill('getting started');

    await expect(searchInput).toHaveAttribute('role', 'combobox');
    await expect(searchInput).toHaveAttribute('aria-expanded', 'true');
    await expect(searchInput).toHaveAttribute('aria-autocomplete', /.+/);
    await expect(page.locator('[role="listbox"]').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[role="option"]').first()).toBeVisible({ timeout: 15000 });

    const status = page.locator('.navbar [role="status"]').first();
    await expect(status).toHaveText(/result/i, { timeout: 15000 });

    const seeAll = page.getByRole('option', { name: /see all/i }).first();
    await expect(seeAll).toBeVisible();
    expect(await seeAll.getAttribute('id'), 'the "See all results" option needs an id for aria-activedescendant').toBeTruthy();
  });

  test('the combobox does not announce results before an explicit query', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    const status = page.locator('.navbar [role="status"]');
    await expect(status).toHaveCount(1);
    await expect(status).toHaveText('');
  });
});

test.describe('Screen-reader exploration: navbar dropdown announcements', () => {
  test('the dropdown toggle exposes menu semantics and opens and closes by keyboard', async ({ page }) => {
    await page.goto('/edge-ai/', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const menuToggle = page.getByRole('banner').getByRole('button', { name: 'Topics' });
    await expect(menuToggle).toHaveAttribute('aria-haspopup', 'menu');
    await expect(menuToggle).toHaveAttribute('aria-expanded', 'false');

    await menuToggle.focus();
    await page.keyboard.press('Enter');

    await expect(menuToggle).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu', { name: 'Topics' });
    await expect(menu).toBeVisible();
    expect(await menu.getByRole('menuitem').count()).toBeGreaterThan(0);

    await page.keyboard.press('Escape');
    await expect(menuToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(menuToggle).toBeFocused();
  });
});
