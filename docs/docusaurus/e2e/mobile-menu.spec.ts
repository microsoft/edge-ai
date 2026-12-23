import { test, expect, type Page } from '@playwright/test';
import { waitForHydration } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { FIRST_CATEGORY } from './_helpers/sidebar';

// WCAG 2.1.2 No Keyboard Trap, 2.4.3 Focus Order, and 2.4.11 Focus Not
// Obscured for the mobile navigation drawer, which covers the page when open.
test.use({ viewport: { width: 390, height: 844 } });

const DRAWER = '.navbar-sidebar';
const TOGGLE = '.navbar__toggle';

interface FocusPosition {
  where: 'body' | 'drawer' | 'toggle' | 'outside';
  description: string;
}

async function focusPosition(page: Page): Promise<FocusPosition> {
  return page.evaluate(({ drawer, toggle }) => {
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || active === document.documentElement) {
      return { where: 'body' as const, description: 'body' };
    }
    const description = `${active.tagName.toLowerCase()} "${(active.getAttribute('aria-label') ?? active.textContent ?? '').trim().slice(0, 40)}"`;
    if (active.closest(drawer)) {
      return { where: 'drawer' as const, description };
    }
    return { where: active.matches(toggle) ? 'toggle' as const : 'outside' as const, description };
  }, { drawer: DRAWER, toggle: TOGGLE });
}

async function openDrawerByKeyboard(page: Page) {
  await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
  // The toggle opens the drawer through a React handler, so hydration must finish first.
  await waitForHydration(page);
  const toggle = page.locator(TOGGLE);
  await expect(toggle).toBeVisible();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.navbar')).toHaveClass(/navbar-sidebar--show/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const drawer = page.locator(DRAWER);
  await expect(drawer).toBeVisible();
  return { toggle, drawer };
}

test.describe('Mobile navigation menu', () => {
  test('the opened drawer passes an axe scan', async ({ page }, testInfo) => {
    await openDrawerByKeyboard(page);
    await expectAxeClean(page, testInfo, { include: DRAWER }, 'mobile drawer');
  });

  test('Tab never drops focus to the page body or behind the open drawer', async ({ page }) => {
    await openDrawerByKeyboard(page);
    const positions: FocusPosition[] = [];
    for (let step = 0; step < 60; step += 1) {
      await page.keyboard.press('Tab');
      positions.push(await focusPosition(page));
    }
    for (let step = 0; step < 10; step += 1) {
      await page.keyboard.press('Shift+Tab');
      positions.push(await focusPosition(page));
    }

    const toBody = positions.filter(({ where }) => where === 'body');
    expect(toBody, 'focus must never fall to <body> while the drawer is open').toEqual([]);

    // Controls outside the drawer sit underneath it, so reaching them while it is
    // open hides the focused control (2.4.11).
    const behind = positions.filter(({ where }) => where === 'outside' || where === 'toggle');
    expect(behind.map(({ description }) => description), 'focus must stay within the open drawer').toEqual([]);
    expect(new Set(positions.map(({ description }) => description)).size, 'Tab must move through the drawer').toBeGreaterThan(3);
  });

  test('focus that cycles within the drawer can leave it with Escape, returning to the toggle', async ({ page }) => {
    const { toggle, drawer } = await openDrawerByKeyboard(page);
    await page.keyboard.press('Tab');
    expect((await focusPosition(page)).where).toBe('drawer');

    await page.keyboard.press('Escape');
    await expect(page.locator('.navbar')).not.toHaveClass(/navbar-sidebar--show/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle, 'Escape must return focus to the menu toggle').toBeFocused();
    await expect(drawer).toBeHidden();
  });

  test('the close button releases focus to the toggle, never to the body', async ({ page }) => {
    const { toggle, drawer } = await openDrawerByKeyboard(page);
    const closeButton = page.getByRole('button', { name: /close navigation bar/i });
    await closeButton.focus();
    await expect(closeButton).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(drawer).toBeHidden();
    await expect(toggle, 'closing must return focus to the menu toggle').toBeFocused();
    expect((await focusPosition(page)).where).not.toBe('body');
  });
});
