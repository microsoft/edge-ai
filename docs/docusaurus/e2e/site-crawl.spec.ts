import { test } from '@playwright/test';
import { PAGES } from './_helpers/pages';
import { visitInvariantPage } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';

// Route-class inventory axe scan: one representative URL per rendered route
// class and per sidebar category (see _helpers/pages.ts), not a crawl of every
// page. Each page gets a single axe pass against WCAG 2.2 A/AA plus best
// practices with zero tolerance for violations and for unreviewed incomplete
// results. The 404 entry exercises the not-found template.
test.describe('Route-class inventory axe scan', () => {
  for (const spec of PAGES) {
    test(`${spec.name} passes an axe scan`, async ({ page }, testInfo) => {
      test.setTimeout(60000);
      await visitInvariantPage(page, spec);
      await expectAxeClean(page, testInfo, {}, spec.name);
    });
  }
});
