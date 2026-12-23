import { test, expect } from '@playwright/test';
import { SITE_PAGES, visitInvariantPage, collectPageSnapshot } from './_helpers/a11yInvariants';

// Structural regression guards over the shared page inventory, so any new route
// inherits them. The site-wide axe gate lives in site-crawl.spec.ts.
test.describe('Structural baseline', () => {
  for (const spec of SITE_PAGES) {
    test(`${spec.name} keeps a coherent landmark and heading structure`, async ({ page }) => {
      await visitInvariantPage(page, spec);
      const snapshot = await collectPageSnapshot(page);

      expect(snapshot.landmarks.main, `${spec.name}: one main landmark`).toBe(1);
      expect(snapshot.landmarks.footer, `${spec.name}: one contentinfo landmark`).toBe(1);
      expect(snapshot.landmarks.banner, `${spec.name}: one banner landmark`).toBe(1);
      expect(snapshot.title.trim().length, `${spec.name}: a document title`).toBeGreaterThan(0);

      const levels = snapshot.headingLevels;
      expect(levels.length, `${spec.name}: has headings`).toBeGreaterThan(0);
      expect(levels.filter((level) => level === 1).length, `${spec.name}: exactly one h1`).toBe(1);
      for (let i = 1; i < levels.length; i += 1) {
        expect(levels[i] - levels[i - 1], `${spec.name}: no skipped heading level at index ${i} (${levels.join(',')})`)
          .toBeLessThanOrEqual(1);
      }
    });

    test(`${spec.name} labels footer column lists with their titles and names the banner`, async ({ page }) => {
      await visitInvariantPage(page, spec);

      // Landmarks take their name from aria-label/aria-labelledby only.
      await expect(page.getByRole('banner')).toHaveAccessibleName('Edge AI documentation header');

      const footerColumns = page.locator('.footer__col');
      const columnCount = await footerColumns.count();
      expect(columnCount, `${spec.name}: footer columns`).toBeGreaterThan(0);
      for (let index = 0; index < columnCount; index += 1) {
        const column = footerColumns.nth(index);
        const title = column.locator('.footer__title').first();
        await expect(title).toBeVisible();
        const list = column.locator('ul.footer__items').first();
        await expect(list).toBeVisible();
        await expect(list, `${spec.name}: footer list ${index} is named by its visible title`)
          .toHaveAccessibleName((await title.textContent())?.trim() ?? '');
      }
    });
  }
});
