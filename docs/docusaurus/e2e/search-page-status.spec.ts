import { test, expect } from '@playwright/test';
import { waitForHydration } from './_helpers/a11yInvariants';

test.describe('Search page status announcements', () => {
  test('announces matching and non-matching query counts from one owned region', async ({ page }) => {
    await page.goto('/edge-ai/search?q=terraform', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const status = page.locator('#search-results-status[role="status"]');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveText(/\d+ documents? found/, { timeout: 15000 });

    // The component owns a single region inside the main landmark.
    await expect(status).toHaveCount(1);
    await expect(page.locator('body > #search-results-status')).toHaveCount(0);
    expect(await status.evaluate((node) => Boolean(node.closest('main, [role="main"]')))).toBe(true);

    // cspell:disable-next-line -- deliberate nonsense token so the query matches nothing
    await page.locator('input[name="q"]').fill('zzzzzzzzqqqq');
    await expect(status).toHaveText(/No documents found/, { timeout: 15000 });
  });

  test('never announces a definitive no-results count while a query is unresolved', async ({ page }) => {
    await page.goto('/edge-ai/search', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const status = page.locator('#search-results-status[role="status"]');
    await expect(status).toHaveCount(1);
    await expect(status).toHaveText('');

    await page.evaluate(() => {
      const node = document.querySelector('#search-results-status');
      if (!node) {
        return;
      }
      const seen: string[] = [];
      (window as unknown as { __statusLog: string[] }).__statusLog = seen;
      new MutationObserver(() => {
        const text = (node.textContent ?? '').trim();
        if (text && seen[seen.length - 1] !== text) {
          seen.push(text);
        }
      }).observe(node, { childList: true, characterData: true, subtree: true });
    });

    await page.locator('input[name="q"]').fill('terraform');
    await expect(status).toHaveText(/\d+ documents? found/, { timeout: 15000 });

    const announcements = await page.evaluate(() => (window as unknown as { __statusLog: string[] }).__statusLog ?? []);
    expect(
      announcements.filter((text) => /No documents found/i.test(text)),
      `the status announced no results for a query that has results: ${JSON.stringify(announcements)}`,
    ).toEqual([]);
  });

  test('the skip link stays the first Tab stop on the search page', async ({ page }) => {
    await page.goto('/edge-ai/search?q=terraform', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: /skip to main content/i })).toBeFocused();
  });
});
