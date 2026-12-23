import { test, expect } from '@playwright/test';
import { waitForHydration } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { measureTextPaint, worstContrast } from './_helpers/contrast';

const HERO = 'section[aria-labelledby="hero-title"]';
// SC 1.4.6 (AAA) is the hero's design target: white text on the dark gradient.
const HERO_TEXT_MINIMUM = 7;

// Homepage hero: white text sits over a gradient, which axe cannot measure, so
// the text is measured here against every gradient stop.
for (const theme of ['light', 'dark'] as const) {
  test.describe(`Homepage hero (${theme} theme)`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/edge-ai/', { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    });

    test('the hero section passes a scoped axe scan', async ({ page }, testInfo) => {
      const hero = page.locator(HERO);
      await expect(hero).toHaveCount(1);
      await expect(hero).toHaveAccessibleName(/\S/);
      await expect(page.getByRole('heading', { level: 1, name: 'Edge AI Platform' })).toBeVisible();
      await expectAxeClean(page, testInfo, { include: HERO }, `${theme} hero`);
    });

    test('the navbar over the hero passes a scoped axe scan', async ({ page }, testInfo) => {
      await expectAxeClean(page, testInfo, { include: 'header' }, `${theme} navbar`);
    });

    test(`hero text holds at least ${HERO_TEXT_MINIMUM}:1 against every gradient stop`, async ({ page }) => {
      const targets = await page.locator(`${HERO} h1, ${HERO} p, ${HERO} a`).evaluateAll((elements) =>
        elements.map((element, index) => {
          element.setAttribute('data-e2e-hero-text', String(index));
          return { index, onOwnSurface: window.getComputedStyle(element).backgroundColor !== 'rgba(0, 0, 0, 0)' };
        }),
      );
      expect(targets.length, 'the hero should render a title, subtitle, and calls to action').toBeGreaterThanOrEqual(3);

      for (const { index, onOwnSurface } of targets) {
        const paint = await measureTextPaint(page, `[data-e2e-hero-text="${index}"]`);
        const ratio = worstContrast(paint);
        if (onOwnSurface) {
          // A filled call-to-action button sits on its own surface, not the gradient.
          expect(ratio, `"${paint.text}" on its own button surface (SC 1.4.3)`).toBeGreaterThanOrEqual(4.5);
          continue;
        }
        expect(
          paint.layers.some((layer) => layer.kind === 'gradient'),
          `"${paint.text}" should be measured against the hero gradient`,
        ).toBe(true);
        expect(ratio, `"${paint.text}" measures ${ratio.toFixed(2)}:1 at the worst gradient stop`)
          .toBeGreaterThanOrEqual(HERO_TEXT_MINIMUM);
      }
    });
  });
}
