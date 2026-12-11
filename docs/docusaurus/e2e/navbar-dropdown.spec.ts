import { test, expect, type Locator, type Page } from '@playwright/test';
import { waitForHydration } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';

// The navbar "Topics" dropdown follows the WAI-ARIA APG menu button pattern.
test.use({ viewport: { width: 1280, height: 900 } });

const MENU_LABEL = 'Topics';

async function setup(page: Page) {
  await page.goto('/edge-ai/', { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);
  const button = page.getByRole('banner').getByRole('button', { name: MENU_LABEL });
  await expect(button).toHaveAttribute('aria-haspopup', 'menu');
  const menu = page.getByRole('menu', { name: MENU_LABEL });
  const items = menu.getByRole('menuitem');
  return { button, menu, items };
}

/** aria-controls may only be present while the element it references exists. */
async function expectControlsIntegrity(page: Page, button: Locator, context: string) {
  const controls = await button.getAttribute('aria-controls');
  const expanded = await button.getAttribute('aria-expanded');
  if (controls) {
    await expect(page.locator(`[id="${controls}"]`), `${context}: aria-controls references a rendered menu`).toHaveCount(1);
    await expect(page.locator(`[id="${controls}"]`)).toHaveAttribute('role', 'menu');
  } else {
    expect(expanded, `${context}: an open menu must be referenced by aria-controls`).not.toBe('true');
  }
}

async function expectOpenWithFocus(page: Page, button: Locator, items: Locator, index: 'first' | 'last') {
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expectControlsIntegrity(page, button, 'open');
  const count = await items.count();
  expect(count).toBeGreaterThan(1);
  const target = index === 'first' ? items.first() : items.nth(count - 1);
  await expect(target).toBeFocused();
  // Roving tabindex: exactly the focused item is in the tab sequence.
  const tabindexes = await items.evaluateAll((elements) => elements.map((element) => element.getAttribute('tabindex')));
  expect(tabindexes.filter((value) => value === '0')).toHaveLength(1);
  expect(tabindexes.filter((value) => value === '-1')).toHaveLength(count - 1);
}

test.describe('Navbar Topics menu button', () => {
  test('closed state has no dangling aria-controls', async ({ page }) => {
    const { button, menu } = await setup(page);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toHaveCount(0);
    await expectControlsIntegrity(page, button, 'closed');
  });

  for (const key of ['Enter', 'Space', 'ArrowDown'] as const) {
    test(`${key} opens the menu and focuses the first item`, async ({ page }) => {
      const { button, items } = await setup(page);
      await button.focus();
      await page.keyboard.press(key === 'Space' ? ' ' : key);
      await expectOpenWithFocus(page, button, items, 'first');
    });
  }

  test('ArrowUp opens the menu and focuses the last item', async ({ page }) => {
    const { button, items } = await setup(page);
    await button.focus();
    await page.keyboard.press('ArrowUp');
    await expectOpenWithFocus(page, button, items, 'last');
  });

  test('arrow keys wrap and Home and End jump within the open menu', async ({ page }) => {
    const { button, items } = await setup(page);
    await button.focus();
    await page.keyboard.press('Enter');
    const count = await items.count();

    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(items.nth(count - 1)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.first(), 'ArrowDown from the last item wraps to the first').toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(items.nth(count - 1), 'ArrowUp from the first item wraps to the last').toBeFocused();
    await page.keyboard.press('Home');
    await expect(items.first()).toBeFocused();
    await expect(items.first()).toHaveAttribute('tabindex', '0');
  });

  test('Escape closes the menu and returns focus to the button', async ({ page }) => {
    const { button, menu, items } = await setup(page);
    await button.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
    await expectControlsIntegrity(page, button, 'after Escape');
  });

  test('Tab closes the menu and moves focus to the next control', async ({ page }) => {
    const { button, menu } = await setup(page);
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();

    await page.keyboard.press('Tab');
    await expect(menu).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    const active = await page.evaluate(() => {
      const element = document.activeElement;
      return {
        onBody: !element || element === document.body,
        inDropdown: Boolean(element?.closest('.navbar__item.dropdown')),
      };
    });
    expect(active.onBody, 'Tab must not drop focus to <body>').toBe(false);
    expect(active.inDropdown, 'Tab must leave the menu button').toBe(false);
    await expectControlsIntegrity(page, button, 'after Tab');
  });

  test('Enter on a menu item navigates to its destination', async ({ page }) => {
    const { button, items } = await setup(page);
    await button.focus();
    await page.keyboard.press('Enter');
    const href = await items.first().getAttribute('href');
    expect(href).toBeTruthy();
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => url.pathname === href);
  });

  test('the open menu passes an axe scan', async ({ page }, testInfo) => {
    const { button, menu } = await setup(page);
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expectAxeClean(page, testInfo, { include: '.navbar__item.dropdown' }, 'open menu');
  });
});
