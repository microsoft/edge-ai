import { test, expect } from '@playwright/test';
import { CONTENT_PAGES, isDocPage, visitInvariantPage } from './_helpers/a11yInvariants';
import { CONFIGURED_CATEGORIES, loadGeneratedSidebar, normalizeRoute, type GeneratedSidebarItem } from './_helpers/sidebar';

// WCAG 1.3.1 and 2.4.8: the current page is identified in the breadcrumb trail
// with aria-current="page", on a non-link, and only once.
const sidebarRoutes = (items: GeneratedSidebarItem[]): string[] => items.flatMap((item) => [
  ...(item.href ? [normalizeRoute(item.href)] : []),
  ...sidebarRoutes(item.items ?? []),
]);
const SIDEBAR_ROUTES = new Set(sidebarRoutes(loadGeneratedSidebar()));
// Docs outside the sidebar render no breadcrumbs.
const BREADCRUMB_PAGES = CONTENT_PAGES.filter((spec) => isDocPage(spec) && SIDEBAR_ROUTES.has(normalizeRoute(spec.path)));

test.describe('Breadcrumb current page', () => {
  for (const spec of BREADCRUMB_PAGES) {
    test(`${spec.name} marks exactly the last crumb as the current page`, async ({ page }) => {
      await visitInvariantPage(page, spec);
      const crumbs = page.getByRole('navigation', { name: 'Breadcrumbs' });

      await expect(crumbs).toHaveCount(1);
      const current = crumbs.locator('[aria-current]');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveAttribute('aria-current', 'page');
      // The current page is not a link to itself.
      expect(await current.evaluate((element) => element.closest('a') === null)).toBe(true);

      const isLast = await current.evaluate((element) => {
        const items = Array.from(element.closest('ul')?.querySelectorAll(':scope > li') ?? []);
        return items[items.length - 1]?.contains(element) ?? false;
      });
      expect(isLast, 'aria-current belongs to the last crumb').toBe(true);

      // Every other crumb either links somewhere else or is plain text without aria-current.
      const links = await crumbs.getByRole('link').evaluateAll((anchors) => anchors.map((anchor) => ({
        href: new URL((anchor as HTMLAnchorElement).href).pathname.replace(/\/+$/, ''),
        current: anchor.getAttribute('aria-current'),
      })));
      const here = new URL(page.url()).pathname.replace(/\/+$/, '');
      expect(links.filter((link) => link.href === here), 'no crumb links to the current page').toEqual([]);
      expect(links.filter((link) => link.current !== null)).toEqual([]);
    });
  }

  test('every configured landing page names itself as the current crumb', async ({ page }) => {
    test.setTimeout(90000);
    for (const category of CONFIGURED_CATEGORIES) {
      await visitInvariantPage(page, { name: category.label, path: category.landingRoute });
      const current = page.getByRole('navigation', { name: 'Breadcrumbs' }).locator('[aria-current="page"]');
      await expect(current, `${category.landingRoute} current crumb`).toHaveCount(1);
      await expect(current).toHaveText(category.label);
    }
  });
});
