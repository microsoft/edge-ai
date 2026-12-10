import { test, expect, type Page } from '@playwright/test';
import { CONTENT_PAGES, visitInvariantPage } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';

const SKIP_LINK = /skip to main content/i;

async function focusState(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    const main = document.querySelector('main, [role="main"]');
    return {
      onBody: !active || active === document.body,
      // Inside the main landmark, or the landmark itself.
      inMain: Boolean(active && main && (active === main || main.contains(active) || active.closest('main, [role="main"]'))),
      description: active ? `${active.tagName.toLowerCase()}#${active.id}.${String(active.className).split(' ')[0]}` : 'null',
    };
  });
}

// WCAG 2.4.1 Bypass Blocks: the skip link is the first Tab stop and moves
// keyboard focus into the main landmark, so the next Tab continues from there.
test.describe('Skip-to-content link', () => {
  for (const spec of CONTENT_PAGES) {
    test(`${spec.name}: activating the skip link moves focus into main content`, async ({ page }) => {
      await visitInvariantPage(page, spec);

      await page.keyboard.press('Tab');
      const skipLink = page.getByRole('link', { name: SKIP_LINK });
      await expect(skipLink).toBeFocused();
      await expect(skipLink).toBeInViewport();

      await page.keyboard.press('Enter');
      await expect.poll(async () => (await focusState(page)).inMain, {
        message: 'focus should land inside the main landmark after activating the skip link',
      }).toBe(true);
      // Focus must persist rather than being dropped after the activation.
      await page.waitForTimeout(300);
      const settled = await focusState(page);
      expect(settled.onBody, `focus fell back to <body> after activation (${settled.description})`).toBe(false);
      expect(settled.inMain, `focus left main after activation (${settled.description})`).toBe(true);

      await page.keyboard.press('Tab');
      const next = await focusState(page);
      if (!next.onBody) {
        expect(next.inMain, `the next Tab should continue inside main, not ${next.description}`).toBe(true);
      }
    });
  }

  test('resolves to the single main landmark on the search route', async ({ page }) => {
    await visitInvariantPage(page, { name: 'search', path: '/edge-ai/search' });

    const skipLink = page.getByRole('link', { name: SKIP_LINK });
    const href = await skipLink.getAttribute('href');
    expect(href, 'the skip link should carry a fragment target for no-JS use').toMatch(/^#/);
    const target = page.locator(`[id="${href!.slice(1)}"]`);
    await expect(target).toHaveCount(1);
    expect(await target.evaluate((node) => node.tagName.toLowerCase() === 'main' || node.getAttribute('role') === 'main')).toBe(true);
    await expect(page.locator('main, [role="main"]')).toHaveCount(1);
  });

  test('post-activation DOM passes an axe scan', async ({ page }, testInfo) => {
    await visitInvariantPage(page, CONTENT_PAGES[0]);
    await page.keyboard.press('Tab');
    await page.getByRole('link', { name: SKIP_LINK }).press('Enter');
    await expectAxeClean(page, testInfo);
  });
});
