import { test, expect, type Page } from '@playwright/test';
import { inventorySpec, visitInvariantPage, waitForHydration } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { FIRST_CATEGORY } from './_helpers/sidebar';

const THEME_TOGGLE = /switch between dark and light mode/i;

async function currentTheme(page: Page): Promise<string | null> {
  return page.locator('html').getAttribute('data-theme');
}

// Color-mode toggle: keyboard activation must switch the document theme, and
// the dark theme must pass the same axe gate as the light theme.
test.describe('Color mode toggle', () => {
  test('keyboard activation announces each state and reaches the other theme', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const toggle = page.getByRole('button', { name: THEME_TOGGLE });
    await expect(toggle).toBeVisible();
    await toggle.focus();
    await expect(toggle).toBeFocused();
    expect(await currentTheme(page)).toBe('light');

    // The toggle cycles system, light, and dark modes, so the theme flips within
    // three presses; every press must change the announced name.
    for (let press = 0; press < 3 && (await currentTheme(page)) !== 'dark'; press += 1) {
      const nameBefore = await toggle.getAttribute('aria-label');
      await page.keyboard.press('Enter');
      await expect.poll(() => toggle.getAttribute('aria-label')).not.toBe(nameBefore);
      await expect(toggle, 'focus must stay on the toggle after activation').toBeFocused();
    }
    await expect.poll(() => currentTheme(page)).toBe('dark');
  });

  for (const path of ['/edge-ai/', FIRST_CATEGORY.landingRoute, '/edge-ai/build-cicd/branch-strategy', '/edge-ai/search?q=terraform']) {
    test(`dark theme ${path} passes an axe scan`, async ({ page }, testInfo) => {
      test.setTimeout(60000);
      await page.emulateMedia({ colorScheme: 'dark' });
      await visitInvariantPage(page, inventorySpec(path));
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expectAxeClean(page, testInfo, {}, `dark ${path}`);
    });
  }
});
