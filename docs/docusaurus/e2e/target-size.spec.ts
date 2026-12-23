import { test, expect } from '@playwright/test';
import { SITE_PAGES, visitInvariantPage } from './_helpers/a11yInvariants';
import { collectTargetSizeViolations } from './_helpers/targetSize';

test.describe('Target size compliance (WCAG 2.5.8)', () => {
  for (const spec of SITE_PAGES) {
    test(`${spec.name} has no SC 2.5.8 target-size violations`, async ({ page }) => {
      await visitInvariantPage(page, spec);
      expect(await collectTargetSizeViolations(page)).toEqual([]);
    });
  }

  test.describe('at a mobile viewport', () => {
    test.use({ viewport: { width: 390, height: 844 } });
    for (const spec of SITE_PAGES.filter((page) => page.path === '/edge-ai/' || page.section)) {
      test(`${spec.name} has no SC 2.5.8 target-size violations on mobile`, async ({ page }) => {
        await visitInvariantPage(page, spec);
        expect(await collectTargetSizeViolations(page)).toEqual([]);
      });
    }
  });
});
