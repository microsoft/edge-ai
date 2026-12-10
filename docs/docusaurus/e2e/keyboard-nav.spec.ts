import { test, expect, type Page } from '@playwright/test';
import { inventorySpec, visitInvariantPage, waitForHydration } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { FIRST_CATEGORY } from './_helpers/sidebar';

const TAB_STOPS = 40;

interface FocusStop {
  index: number;
  description: string;
  visible: boolean;
  focused: { outlineStyle: string; outlineWidth: string; boxShadow: string };
}

function hasIndicator(style: FocusStop['focused']): boolean {
  const outline = style.outlineStyle !== 'none' && (Number.parseFloat(style.outlineWidth) || 0) > 0;
  return outline || (style.boxShadow !== '' && style.boxShadow !== 'none');
}

// Walks real Tab stops and records the focused style of each one, tagging the
// element so its unfocused style can be read once focus has moved on.
async function walkTabStops(page: Page, count: number): Promise<FocusStop[]> {
  const stops: FocusStop[] = [];
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate((stopIndex) => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body) {
        return null;
      }
      active.setAttribute('data-e2e-tab-stop', String(stopIndex));
      const style = window.getComputedStyle(active);
      const rect = active.getBoundingClientRect();
      return {
        index: stopIndex,
        description: `${active.tagName.toLowerCase()} "${(active.getAttribute('aria-label') ?? active.textContent ?? '').trim().slice(0, 40)}"`,
        visible: rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden',
        focused: { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, boxShadow: style.boxShadow },
      };
    }, index);
    if (stop) {
      stops.push(stop);
    }
  }
  return stops;
}

// WCAG 2.1.1 Keyboard and 2.4.7 Focus Visible: navigation is operable by
// keyboard and every Tab stop shows an indicator that differs from its resting
// style.
test.describe('Keyboard navigation', () => {
  test('navbar links are reachable via Tab from the top of the page', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const docNavLink = page.getByRole('banner').getByRole('link', { name: 'Documentation', exact: true });
    await expect(docNavLink).toBeVisible();

    let focusedDocLink = false;
    for (let i = 0; i < 12 && !focusedDocLink; i += 1) {
      await page.keyboard.press('Tab');
      focusedDocLink = await docNavLink.evaluate((el) => el === document.activeElement);
    }
    expect(focusedDocLink).toBe(true);
  });

  for (const path of ['/edge-ai/', FIRST_CATEGORY.landingRoute, '/edge-ai/build-cicd/branch-strategy']) {
    test(`every Tab stop on ${path} shows a visible focus indicator`, async ({ page }) => {
      test.setTimeout(90000);
      await visitInvariantPage(page, inventorySpec(path));

      const stops = await walkTabStops(page, TAB_STOPS);
      expect(stops.length, 'Tab should keep moving focus to controls').toBeGreaterThan(TAB_STOPS / 2);

      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const resting = await page.evaluate(() =>
        Object.fromEntries(Array.from(document.querySelectorAll<HTMLElement>('[data-e2e-tab-stop]')).map((element) => {
          const style = window.getComputedStyle(element);
          return [element.dataset.e2eTabStop, `${style.outlineStyle} ${style.outlineWidth} | ${style.boxShadow}`];
        })),
      );

      const failures = stops
        .filter((stop) => {
          const focusedSignature = `${stop.focused.outlineStyle} ${stop.focused.outlineWidth} | ${stop.focused.boxShadow}`;
          return !stop.visible || !hasIndicator(stop.focused) || resting[String(stop.index)] === focusedSignature;
        })
        .map((stop) => ({ ...stop, resting: resting[String(stop.index)] }));
      expect(failures, `Tab stops without a visible, focus-specific indicator: ${JSON.stringify(failures, null, 2)}`).toEqual([]);
    });
  }

  test('doc page initial state passes an axe scan', async ({ page }, testInfo) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    await expect(page.getByRole('main')).toBeVisible();
    await expectAxeClean(page, testInfo);
  });
});
