import { test, expect } from '@playwright/test';
import { SITE_PAGES, collectPageSnapshot, isDocPage, visitInvariantPage, waitForHydration } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { CONFIGURED_CATEGORIES, FIRST_CATEGORY, loadGeneratedSidebar, normalizeRoute, type GeneratedSidebarItem } from './_helpers/sidebar';

// A child page per configured category, plus a page nested under a category
// without a landing page, derived from the sidebar Docusaurus generated.
interface CrumbCase {
  route: string;
  links: Array<{ label: string; href: string }>;
  plain: string[];
}

function crumbCases(): CrumbCase[] {
  const cases: CrumbCase[] = [];
  const visit = (items: GeneratedSidebarItem[], ancestors: Array<{ label: string; href: string | null }>) => {
    for (const item of items) {
      if (item.type === 'category') {
        const first = item.items?.[0];
        const readmeLanding = first?.type === 'link' && !first.unlisted && /\/README$/.test(first.docId ?? '') ? first.href : undefined;
        const landing = item.linkUnlisted ? undefined : item.href ?? readmeLanding;
        visit(item.items ?? [], [...ancestors, {
          label: item.label,
          href: landing ? normalizeRoute(landing) : null,
        }]);
      } else if (item.type === 'link' && item.href && !item.unlisted && ancestors.length > 0) {
        const route = normalizeRoute(item.href);
        if (ancestors.some((ancestor) => ancestor.href === route)) {
          continue;
        }
        const linked = ancestors.filter((ancestor): ancestor is { label: string; href: string } => ancestor.href !== null);
        const plain = ancestors.filter((ancestor) => ancestor.href === null).map((ancestor) => ancestor.label);
        cases.push({ route, links: linked, plain });
      }
    }
  };
  visit(loadGeneratedSidebar(), []);
  const firstPerCategory = CONFIGURED_CATEGORIES
    .map((category) => cases.find((crumb) => crumb.links[0]?.href === category.landingRoute))
    .filter((crumb): crumb is CrumbCase => crumb !== undefined);
  const deepest = [...cases].sort((a, b) => b.links.length + b.plain.length - (a.links.length + a.plain.length))[0];
  const withPlain = cases.find((crumb) => crumb.plain.length > 0);
  return [...new Set([...firstPerCategory, deepest, withPlain].filter((crumb): crumb is CrumbCase => Boolean(crumb)))];
}

test.describe('Document navigation', () => {
  for (const pageCase of SITE_PAGES) {
    test(`${pageCase.name} exposes banner, navigation, main, and grouped content semantics`, async ({ page }) => {
      await visitInvariantPage(page, pageCase);

      const snapshot = await collectPageSnapshot(page);
      expect(snapshot.landmarks.banner, `${pageCase.name} should expose a banner landmark`).toBeGreaterThan(0);
      expect(snapshot.landmarks.navigation, `${pageCase.name} should expose a navigation landmark`).toBeGreaterThan(0);
      expect(snapshot.landmarks.main, `${pageCase.name} should expose a main landmark`).toBeGreaterThan(0);
      // Only doc pages with in-page headings render a table of contents.
      const hasSections = await page.locator('.theme-doc-markdown h2').count();
      if (isDocPage(pageCase) && hasSections > 0) {
        expect(snapshot.tocHeading, `${pageCase.name} should expose an article TOC heading`).toMatch(/article/i);
      }
      expect(snapshot.footerTitles.length, `${pageCase.name} should expose footer group titles`).toBeGreaterThan(0);
    });
  }

  test('sidebar renders and breadcrumbs are present on a doc page', async ({ page }, testInfo) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    await expect(page.locator('.theme-doc-sidebar-container')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Breadcrumbs' })).toBeVisible();
    await expectAxeClean(page, testInfo);
  });

  test('section breadcrumbs on child pages link to their landing pages', async ({ page }) => {
    test.setTimeout(120000);
    const cases = crumbCases();
    expect(cases.length, 'the generated sidebar should yield breadcrumb cases').toBeGreaterThanOrEqual(CONFIGURED_CATEGORIES.length);
    expect(cases.some((crumb) => crumb.plain.length > 0), 'a crumb without a landing page should be covered').toBe(true);

    for (const { route, links, plain } of cases) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);
      const crumbs = page.getByRole('navigation', { name: 'Breadcrumbs' });

      for (const { label, href } of links) {
        await expect(
          crumbs.getByRole('link', { name: label, exact: true }),
          `${route}: "${label}" crumb should link to its landing page`,
        ).toHaveAttribute('href', href);
      }

      // A crumb without a landing page must not look like a link.
      for (const label of plain) {
        await expect(crumbs.getByRole('link', { name: label, exact: true })).toHaveCount(0);
        const crumb = crumbs.locator('span.breadcrumbs__link', { hasText: label }).first();
        const [crumbColor, bodyColor] = await crumb.evaluate((element) => [
          getComputedStyle(element).color,
          getComputedStyle(document.body).color,
        ]);
        expect(crumbColor, `${route}: "${label}" crumb should use body text color`).toBe(bodyColor);
      }
    }
  });

  test('pagination navigates to an adjacent doc', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const nextLink = page.locator('.pagination-nav__link--next');
    await expect(nextLink).toBeVisible();
    await nextLink.click();
    await page.waitForURL((url) => normalizeRoute(url.pathname) !== FIRST_CATEGORY.landingRoute);
    await waitForHydration(page);
    await expect(page.getByRole('main')).toBeVisible();
  });
});
