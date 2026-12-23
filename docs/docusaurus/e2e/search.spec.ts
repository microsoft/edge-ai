import { test, expect, type Page } from '@playwright/test';
import { SITE_PAGES, isDocPage, openSearchWidget, visitInvariantPage, waitForHydration } from './_helpers/a11yInvariants';
import { expectAxeClean } from './_helpers/axe';
import { FIRST_CATEGORY, normalizeRoute } from './_helpers/sidebar';

const SHORTCUT_DESCRIPTION = 'Keyboard shortcut: Control plus K';

// The navbar search (@easyops-cn/docusaurus-search-local) is wrapped by the
// SearchBar swizzle to complete the WAI-ARIA APG combobox pattern.
test.describe('Search', () => {
  for (const pageCase of SITE_PAGES.filter((spec) => isDocPage(spec) || spec.path === '/edge-ai/')) {
    test(`${pageCase.name} keeps the search widget semantically wired at rest`, async ({ page }) => {
      await visitInvariantPage(page, pageCase);

      const searchInput = page.locator('.navbar__search-input').first();
      await expect(searchInput).toBeVisible();
      // At rest the input owns no popup, so combobox-only state is absent.
      await expect(searchInput).not.toHaveAttribute('role', 'combobox');
      await expect(searchInput).not.toHaveAttribute('aria-expanded', /.*/);
      await expect(searchInput).not.toHaveAttribute('aria-activedescendant', /.*/);
      await expect(searchInput).not.toHaveAttribute('aria-labelledby', /.*/);
      await expect(searchInput).toHaveAttribute('aria-label', /\S/);
      await expect(searchInput).toHaveAccessibleDescription(new RegExp(SHORTCUT_DESCRIPTION));
    });
  }

  test('names the input directly and keeps the shortcut description visually hidden', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const searchInput = page.locator('.navbar__search-input').first();
    await searchInput.click();
    await expect(page.locator('.navbar__search h2, header h2')).toHaveCount(0);
    await expect(searchInput).toHaveAccessibleName('Search');

    const describedBy = (await searchInput.getAttribute('aria-describedby'))?.split(/\s+/) ?? [];
    const descriptions = await Promise.all(describedBy.map(async (id) => {
      const node = page.locator(`[id="${id}"]`);
      return { id, text: (await node.textContent())?.trim() ?? '', box: await node.boundingBox() };
    }));
    const shortcut = descriptions.find((description) => description.text === SHORTCUT_DESCRIPTION);
    expect(shortcut, `aria-describedby should reference the shortcut description: ${JSON.stringify(descriptions)}`).toBeDefined();
    expect(shortcut!.box, 'the description node should be attached').not.toBeNull();
    expect(shortcut!.box!.width).toBeLessThanOrEqual(1);
    expect(shortcut!.box!.height).toBeLessThanOrEqual(1);
  });

  async function openResults(page: Page) {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    const searchInput = await openSearchWidget(page);
    await searchInput.fill('getting started');
    await expect(page.locator('[role="listbox"]').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[role="option"]').first()).toBeVisible({ timeout: 15000 });
    return searchInput;
  }

  test('typing a query surfaces operable results that pass an axe scan', async ({ page }, testInfo) => {
    await openResults(page);
    await expectAxeClean(page, testInfo, { include: '.navbar__search' }, 'open search');
  });

  test('search results are announced once per settled query, not once per keystroke', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    const searchInput = await openSearchWidget(page);

    await page.evaluate(() => {
      const status = document.querySelector('.navbar [role="status"]');
      const log: { text: string; at: number }[] = [];
      (window as unknown as { __statusWrites: typeof log }).__statusWrites = log;
      if (!status) {
        return;
      }
      new MutationObserver(() => {
        const text = (status.textContent || '').trim();
        if (text) {
          log.push({ text, at: performance.now() });
        }
      }).observe(status, { childList: true, characterData: true, subtree: true });
    });

    // Typing slower than a short debounce but faster than the 400 ms quiet period.
    const TYPING_INTERVAL_MS = 160;
    const QUIET_FLOOR_MS = 250;

    await searchInput.pressSequentially('getting started', { delay: TYPING_INTERVAL_MS });
    const lastInputAt = await page.evaluate(() => performance.now());
    await expect(page.locator('[role="listbox"] [role="option"]').first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1200);

    const writes = await page.evaluate(() => (window as unknown as { __statusWrites: { text: string; at: number }[] }).__statusWrites ?? []);
    const rendered = JSON.stringify(writes);
    expect(writes.length, `expected at least one announcement, got ${rendered}`).toBeGreaterThan(0);
    expect(writes.length, `a settled query should produce one announcement: ${rendered}`).toBeLessThanOrEqual(3);
    for (const [index, write] of writes.slice(1).entries()) {
      expect(write.at - writes[index].at, `announcements too close together: ${rendered}`).toBeGreaterThanOrEqual(QUIET_FLOOR_MS);
    }
    expect(writes[0].at - lastInputAt, `an announcement landed before typing settled: ${rendered}`).toBeGreaterThanOrEqual(QUIET_FLOOR_MS);
    expect(writes[writes.length - 1].text).toMatch(/No results|\d+ results?/i);
  });

  test('the combobox exposes the required APG structure', async ({ page }) => {
    const searchInput = await openResults(page);

    await expect(searchInput).toHaveAttribute('role', 'combobox');
    await expect(searchInput).toHaveAttribute('aria-autocomplete', 'list');
    await expect(searchInput).toHaveAttribute('aria-expanded', 'true');

    const listbox = page.locator('[role="listbox"]').first();
    const listboxId = await listbox.getAttribute('id');
    expect(listboxId).toBeTruthy();
    await expect(searchInput).toHaveAttribute('aria-controls', listboxId as string);

    const options = page.locator('[role="listbox"] [role="option"]');
    const ids = await options.evaluateAll((elements) => elements.map((element) => element.id));
    expect(ids.every(Boolean), 'every option needs an id for aria-activedescendant').toBe(true);
    expect(new Set(ids).size, 'option ids must be unique').toBe(ids.length);
  });

  test('the results dropdown is keyboard operable', async ({ page }) => {
    const searchInput = await openResults(page);

    await searchInput.press('ArrowDown');
    const activeId = await searchInput.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    await expect(page.locator(`[id="${activeId}"]`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[role="listbox"] [aria-selected="true"]')).toHaveCount(1);

    await searchInput.press('Enter');
    await page.waitForURL((url) => normalizeRoute(url.pathname) !== FIRST_CATEGORY.landingRoute || url.hash !== '', { timeout: 15000 });
  });

  test('Escape dismisses the open dropdown', async ({ page }) => {
    const searchInput = await openResults(page);
    await searchInput.press('Escape');
    await expect(page.locator('[role="option"]').first()).toBeHidden({ timeout: 5000 });
    await expect(searchInput).toHaveAttribute('aria-expanded', 'false');
    await expect(searchInput).toBeFocused();
  });

  test('Escape clears combobox state when the query returns no results', async ({ page }) => {
    await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    const searchInput = await openSearchWidget(page);
    // cspell:disable-next-line
    await searchInput.fill('zzzzqqqxnotarealdocumentterm');
    await page.waitForTimeout(600);
    await searchInput.press('Escape');
    await expect(searchInput).not.toHaveAttribute('aria-activedescendant', /.*/);
    await expect(page.locator('[role="listbox"] [role="option"]')).toHaveCount(0);
  });
});
