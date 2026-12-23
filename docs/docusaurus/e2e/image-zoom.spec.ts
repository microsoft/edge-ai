import { test, expect } from '@playwright/test';
import { visitInvariantPage } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { PAGES } from './_helpers/pages';

// docusaurus-plugin-image-zoom (medium-zoom) opens on pointer click only; the
// imageZoomKeyboard client module makes each zoomable image a named button
// that opens with Enter or Space and gets focus back on close (WCAG 2.1.1, 2.4.3).
const IMAGE_PAGE = PAGES.find((spec) => spec.path === '/edge-ai/solution-adr-library/cicd-gitops');
const ZOOMABLE = '.markdown :not(em) > img:not(a img)';
const OVERLAY = '.medium-zoom-overlay';

test.describe('Image zoom keyboard support', () => {
  test.beforeEach(async ({ page }) => {
    expect(IMAGE_PAGE, 'the inventory should include the GitOps ADR image page').toBeDefined();
    await visitInvariantPage(page, IMAGE_PAGE!);
  });

  test('content images are focusable buttons named after their alt text', async ({ page }) => {
    const images = page.locator(ZOOMABLE);
    const count = await images.count();
    expect(count).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      const image = images.nth(index);
      const alt = (await image.getAttribute('alt'))?.trim() ?? '';
      expect(alt, `image ${index + 1} needs alt text`).not.toBe('');
      await expect(image).toHaveAttribute('role', 'button');
      await expect(image).toHaveAttribute('tabindex', '0');
      await expect(image).toHaveAccessibleName(`Zoom image: ${alt}`);
    }
  });

  for (const key of ['Enter', 'Space'] as const) {
    test(`${key} opens the zoom overlay and Escape closes it with focus restored`, async ({ page }) => {
      const image = page.locator(ZOOMABLE).first();
      await image.scrollIntoViewIfNeeded();
      await image.focus();
      await expect(image).toBeFocused();

      await page.keyboard.press(key === 'Space' ? ' ' : key);
      await expect(page.locator(OVERLAY)).toBeVisible();
      const zoomed = page.locator('.medium-zoom-image--opened');
      await expect(zoomed).toHaveCount(1);
      // medium-zoom ignores close requests until its 300 ms open transition has ended.
      await expect.poll(() => zoomed.evaluate((element) => element.getAnimations().length)).toBe(0);

      await page.keyboard.press('Escape');
      await expect(page.locator(OVERLAY)).toHaveCount(0);
      await expect(page.locator('.medium-zoom-image--opened')).toHaveCount(0);
      await expect(image, 'focus returns to the image that opened the zoom').toBeFocused();
    });
  }

  test('a zoomable image is reachable with Tab and shows a focus indicator', async ({ page }) => {
    const image = page.locator(ZOOMABLE).first();
    let reached = false;
    for (let step = 0; step < 120 && !reached; step += 1) {
      await page.keyboard.press('Tab');
      reached = await image.evaluate((element) => element === document.activeElement);
    }
    expect(reached, 'Tab should reach the first zoomable image').toBe(true);
    const style = await image.evaluate((element) => {
      const computed = window.getComputedStyle(element);
      return { outlineStyle: computed.outlineStyle, outlineWidth: computed.outlineWidth, boxShadow: computed.boxShadow };
    });
    const visible = (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
    expect(visible, `focused image indicator: ${JSON.stringify(style)}`).toBe(true);
  });

  test('the page with zoomable images passes an axe scan', async ({ page }, testInfo) => {
    await expectAxeClean(page, testInfo, { include: '.markdown' }, 'image zoom page');
  });
});
