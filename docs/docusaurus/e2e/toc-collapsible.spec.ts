import { test, expect } from '@playwright/test';
import { visitInvariantPage } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { PAGES } from './_helpers/pages';

// Below the desktop breakpoint the table of contents collapses behind a
// disclosure button that must expose its state and controlled region.
test.use({ viewport: { width: 390, height: 844 } });

const TOC_PAGE = PAGES.find((spec) => spec.name === 'content (branch strategy)') ?? PAGES[1];
const TOGGLE = '.theme-doc-toc-mobile button';

test.describe('Mobile table of contents disclosure', () => {
  test('the toggle exposes expanded state and a controlled region that exists in both states', async ({ page }) => {
    await visitInvariantPage(page, TOC_PAGE);
    const toggle = page.locator(TOGGLE);
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAccessibleName(/on this page/i);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    const controls = await toggle.getAttribute('aria-controls');
    expect(controls, 'the toggle should reference the region it controls').toBeTruthy();
    const region = page.locator(`[id="${controls}"]`);
    await expect(region, 'aria-controls must reference an element that exists while collapsed').toHaveCount(1);
    await expect(region.getByRole('link')).toHaveCount(0);

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(region).toHaveCount(1);
    const links = region.getByRole('link');
    await expect(links.first()).toBeVisible();
    expect(await links.count()).toBeGreaterThan(1);

    await page.keyboard.press('Tab');
    await expect(links.first(), 'the next Tab reaches the first table of contents link').toBeFocused();

    await toggle.focus();
    await page.keyboard.press(' ');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(region).toHaveCount(1);
    await expect(links.first()).toBeHidden();
  });

  test('activating a table of contents link moves to its heading', async ({ page }) => {
    await visitInvariantPage(page, TOC_PAGE);
    const toggle = page.locator(TOGGLE);
    await toggle.click();
    const link = page.locator(`[id="${await toggle.getAttribute('aria-controls')}"] a`).nth(1);
    const href = await link.getAttribute('href');
    expect(href).toMatch(/^#/);
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator(`[id="${href!.slice(1)}"]`)).toBeInViewport();
  });

  test('the expanded table of contents passes an axe scan', async ({ page }, testInfo) => {
    await visitInvariantPage(page, TOC_PAGE);
    await page.locator(TOGGLE).click();
    await expect(page.locator(TOGGLE)).toHaveAttribute('aria-expanded', 'true');
    await expectAxeClean(page, testInfo, { include: '.theme-doc-toc-mobile' }, 'expanded toc');
  });
});
