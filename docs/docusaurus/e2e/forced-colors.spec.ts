import { test, expect } from '@playwright/test';
import { PAGES } from './_helpers/pages';
import { openSearchWidget, visitInvariantPage, waitForHydration } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { FIRST_CATEGORY } from './_helpers/sidebar';

test.use({ contextOptions: { forcedColors: 'active' } });

test.describe('Forced-colors accessibility regression locks', () => {
  for (const spec of PAGES) {
    test(`${spec.name} passes an axe scan in forced-colors mode`, async ({ page }, testInfo) => {
      test.setTimeout(60000);
      await visitInvariantPage(page, spec);
      expect(await page.evaluate(() => window.matchMedia('(forced-colors: active)').matches)).toBe(true);
      await expectAxeClean(page, testInfo, {}, `forced-colors ${spec.name}`);
    });
  }

  test('keeps the selected search result distinguishable from its selection background', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    // Without emulation in effect the comparisons below would pass trivially.
    const emulationActive = await page.evaluate(() => window.matchMedia('(forced-colors: active)').matches);
    expect(emulationActive, 'forced-colors emulation must be in effect for this check to mean anything').toBe(true);

    const searchInput = await openSearchWidget(page);
    await searchInput.fill('getting');
    await expect(page.locator('[role="listbox"] [role="option"]').first()).toBeVisible({ timeout: 15000 });
    await searchInput.press('ArrowDown');
    await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);

    // System colors resolve from the OS palette, so the contract is inequalities.
    const resolved = await page.evaluate(() => {
      const node = document.querySelector('[role="option"][aria-selected="true"]');
      if (!node) {
        return null;
      }
      const style = window.getComputedStyle(node);
      return {
        background: style.backgroundColor,
        foreground: style.color,
        outline: style.outlineColor,
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    });

    expect(resolved, 'a selected option must be present').not.toBeNull();
    expect(resolved!.outline, `outline must not match the selection background (${JSON.stringify(resolved)})`).not.toBe(resolved!.background);
    expect(resolved!.foreground, `text must not match the selection background (${JSON.stringify(resolved)})`).not.toBe(resolved!.background);
    expect(resolved!.outlineStyle).not.toBe('none');
    expect(Number.parseFloat(resolved!.outlineWidth), 'the selection outline must have a non-zero width').toBeGreaterThan(0);
  });
});
