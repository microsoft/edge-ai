import { test, expect, type Page } from '@playwright/test';
import { SITE_PAGES, isDocPage, visitInvariantPage, waitForHydration } from './_helpers/a11yInvariants';
import { validateRovingTabindex } from './_helpers/focus';
import { FIRST_CATEGORY, normalizeRoute } from './_helpers/sidebar';

// Behavioral keyboard and focus conformance against the real Docusaurus hooks:
// focus order (2.4.3), focus visibility (2.4.7), and indicator size (2.4.11 /
// 2.4.13 guidance). Contrast and structural ARIA checks stay in the axe specs.

async function expectFocusOnMainLandmark(page: Page, context: string): Promise<void> {
  await expect.poll(
    () => page.evaluate(() => {
      const main = document.querySelector('main, [role="main"]');
      return Boolean(main && document.activeElement === main);
    }),
    { message: `${context}: focus should rest on the main landmark` },
  ).toBe(true);
}

async function expectNextTabEntersMain(page: Page, context: string): Promise<void> {
  await page.keyboard.press('Tab');
  const tabState = await page.evaluate(() => {
    const main = document.querySelector('main, [role="main"]');
    const active = document.activeElement as HTMLElement | null;
    return {
      insideMain: Boolean(main && active && active !== main && main.contains(active)),
      activeDescription: active ? `${active.tagName.toLowerCase()} ${active.getAttribute('href') ?? ''}` : 'null',
    };
  });
  expect(
    tabState.insideMain,
    `${context}: the first Tab after navigation should focus an element inside main content, but focus moved to ${tabState.activeDescription}`,
  ).toBe(true);
}

test.describe('Focus management', () => {
  for (const pageCase of SITE_PAGES.filter((spec) => isDocPage(spec) || spec.path === '/edge-ai/')) {
    test(`${pageCase.name} draws a focus outline of at least 2 CSS px on the first control`, async ({ page }) => {
      await visitInvariantPage(page, pageCase);
      await page.keyboard.press('Tab');
      const styles = await page.evaluate(() => {
        const computed = window.getComputedStyle(document.activeElement as Element);
        return { outlineWidth: computed.outlineWidth, outlineStyle: computed.outlineStyle, tag: document.activeElement?.tagName };
      });
      expect(styles.tag, `${pageCase.name}: the first Tab should focus a control`).not.toBe('BODY');
      expect(styles.outlineStyle, `${pageCase.name} should draw a focus outline style`).not.toMatch(/none/i);
      expect(Number.parseFloat(styles.outlineWidth) || 0).toBeGreaterThanOrEqual(2);
    });

    // Every focusable control is measured rather than sampled: the indicator must
    // be at least 2 CSS px thick, as an outline or as a box-shadow ring.
    test(`${pageCase.name} draws a focus indicator of at least 2 CSS px on every control`, async ({ page }) => {
      await visitInvariantPage(page, pageCase);
      // :focus-visible applies to programmatic focus only after keyboard interaction.
      await page.keyboard.press('Tab');

      const thinIndicators = await page.evaluate(() => {
        const selector = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
        const shadowSpread = (shadow: string) => {
          if (!shadow || shadow === 'none') {
            return 0;
          }
          return Math.max(...shadow.split(/,(?![^(]*\))/).map((layer) => {
            const lengths = layer.replace(/rgba?\([^)]*\)/g, '').match(/-?[\d.]+px/g) ?? [];
            const blur = Number.parseFloat(lengths[2] ?? '0');
            const spread = Number.parseFloat(lengths[3] ?? '0');
            return Math.max(spread, blur / 2);
          }));
        };
        const offenders = [];
        for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
          if (element.getClientRects().length === 0 || (element as HTMLButtonElement).disabled) {
            continue;
          }
          element.focus({ preventScroll: true });
          if (document.activeElement !== element) {
            continue;
          }
          const computed = window.getComputedStyle(element);
          const outline = computed.outlineStyle !== 'none' ? Number.parseFloat(computed.outlineWidth) || 0 : 0;
          if (outline < 2 && shadowSpread(computed.boxShadow) < 2) {
            offenders.push({
              tag: element.tagName.toLowerCase(),
              className: String(element.className || '').split(' ')[0],
              text: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 30),
              outline: `${computed.outlineStyle} ${computed.outlineWidth}`,
              boxShadow: computed.boxShadow,
            });
          }
        }
        return offenders;
      });

      expect(thinIndicators, `${pageCase.name} has controls with a focus indicator under 2 CSS px: ${JSON.stringify(thinIndicators)}`)
        .toEqual([]);
    });
  }

  test('skip link is first in the focus order', async ({ page }) => {
    await page.goto('/edge-ai/', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: /skip to main content/i })).toBeFocused();
  });

  test('activating a top navigation link moves focus to main content', async ({ page }) => {
    await page.goto('/edge-ai/', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const primaryLink = page.getByRole('banner').getByRole('link', { name: 'Documentation', exact: true });
    await primaryLink.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => normalizeRoute(url.pathname) !== '/edge-ai');

    await expectFocusOnMainLandmark(page, 'After activating a top navigation link');
    await expectNextTabEntersMain(page, 'After activating a top navigation link');
  });

  test('the navbar dropdown is a roving-tabindex menu opened from the keyboard', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const dropdownToggle = page.locator('.navbar__item.dropdown button.navbar__link').first();
    await dropdownToggle.focus();
    await dropdownToggle.press('ArrowDown');

    const dropdownMenu = page.locator('.navbar__item.dropdown [role="menu"]').first();
    await expect(dropdownMenu).toBeVisible();
    expect(await validateRovingTabindex(page, '.navbar__item.dropdown [role="menu"]')).toBe(true);
    await expect(dropdownMenu.getByRole('menuitem').first()).toBeFocused();
  });

  test('activating a navbar dropdown item moves focus to main content', async ({ page }) => {
    await page.goto('/edge-ai/', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const dropdownToggle = page.locator('.navbar__item.dropdown button.navbar__link').first();
    await dropdownToggle.focus();
    await dropdownToggle.press('ArrowDown');
    const firstItem = page.locator('.navbar__item.dropdown [role="menuitem"]').first();
    await expect(firstItem).toBeFocused();
    await firstItem.press('Enter');
    await page.waitForURL((url) => normalizeRoute(url.pathname) !== '/edge-ai');

    await expectFocusOnMainLandmark(page, 'After activating a navbar dropdown item');
    await expectNextTabEntersMain(page, 'After activating a navbar dropdown item');
  });

  test('returning to the landing page moves focus to main content', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const brand = page.locator('.navbar__inner .navbar__brand');
    await brand.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => normalizeRoute(url.pathname) === '/edge-ai');

    await expectFocusOnMainLandmark(page, 'After returning to the landing page');
  });

  test('navigating between docs pages moves focus to main content', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const sidebarLink = page
      .locator(`nav.menu a.menu__link[href]:not([aria-current="page"]):not([href="${FIRST_CATEGORY.landingRoute}"])`)
      .first();
    const target = await sidebarLink.getAttribute('href');
    expect(target, 'the docs sidebar should expose a sibling page link').toBeTruthy();
    expect(normalizeRoute(target as string)).not.toBe(FIRST_CATEGORY.landingRoute);

    await sidebarLink.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => normalizeRoute(url.pathname) === normalizeRoute(target as string));

    await expectFocusOnMainLandmark(page, 'After navigating between docs pages');
    await expectNextTabEntersMain(page, 'After navigating between docs pages');
  });
});
