import { test, expect } from '@playwright/test';
import { PAGES } from './_helpers/pages';
import { visitInvariantPage } from './_helpers/a11yInvariants';

const TABLE_PAGES = PAGES.filter((spec) => spec.features?.includes('table'));

test('the inventory includes pages with tables', () => {
  expect(TABLE_PAGES.length).toBeGreaterThan(0);
});

test.describe('Table accessibility regression locks', () => {
  for (const spec of TABLE_PAGES) {
    test(`${spec.name}: every data table is named, scoped, and in a focusable scroll group`, async ({ page }) => {
      await visitInvariantPage(page, spec);

      const report = await page.locator('main table').evaluateAll((tables) => tables.map((table, index) => {
        const wrapper = table.parentElement?.classList.contains('tableWrapper') ? table.parentElement : null;
        const labelledBy = table.getAttribute('aria-labelledby');
        const labelTarget = labelledBy ? document.getElementById(labelledBy) : null;
        const caption = table.querySelector(':scope > caption')?.textContent?.trim() ?? '';
        const headerCells = Array.from(table.querySelectorAll('thead th'));
        return {
          index,
          wrapped: Boolean(wrapper),
          wrapperTabindex: wrapper?.getAttribute('tabindex') ?? null,
          wrapperRole: wrapper?.getAttribute('role') ?? null,
          wrapperName: wrapper?.getAttribute('aria-label')?.trim() ?? '',
          tableTabindex: table.getAttribute('tabindex'),
          name: caption || (labelTarget?.textContent ?? '').trim() || (table.getAttribute('aria-label') ?? '').trim(),
          nameSource: caption ? 'caption' : labelTarget?.tagName.toLowerCase() ?? (table.hasAttribute('aria-label') ? 'aria-label' : 'none'),
          headerCount: headerCells.length,
          unscopedHeaders: headerCells.filter((cell) => cell.getAttribute('scope') !== 'col').length,
        };
      }));

      expect(report.length, `${spec.name} is inventoried as having tables`).toBeGreaterThan(0);
      for (const table of report) {
        const context = `${spec.name} table ${table.index + 1}`;
        expect(table.wrapped, `${context} is wrapped`).toBe(true);
        expect(table.wrapperTabindex, `${context} wrapper takes the tab stop`).toBe('0');
        // A named group, not a region, avoids duplicate landmarks on multi-table pages.
        expect(table.wrapperRole, `${context} wrapper role`).toBe('group');
        expect(table.wrapperName, `${context} wrapper name`).not.toBe('');
        expect(table.tableTabindex, `${context} table keeps native table navigation`).toBeNull();
        expect(table.name, `${context} has an accessible name`).not.toBe('');
        expect(table.nameSource, `${context} is named by a caption, a heading, or the page title`).toMatch(/^(caption|h[1-6]|aria-label)$/);
        expect(table.headerCount, `${context} has column headers`).toBeGreaterThan(0);
        expect(table.unscopedHeaders, `${context} column headers carry scope="col"`).toBe(0);
      }
    });
  }
});
