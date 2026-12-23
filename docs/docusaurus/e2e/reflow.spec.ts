import { test, expect, type Page } from '@playwright/test';
import { CONTENT_PAGES, openSearchWidget, visitInvariantPage } from './_helpers/a11yInvariants';

async function expandNavbarSearch(page: Page) {
  const input = await openSearchWidget(page);
  await input.fill('terraform');
  await page.locator('[role="listbox"]').first().waitFor({ state: 'visible', timeout: 30000 });
  return input;
}

// Sub-pixel rounding can leave scrollWidth one pixel beyond clientWidth.
const hasNoHorizontalScroll = () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;

/**
 * Content wider than its box is conformant only inside a container the user can
 * scroll with the keyboard: the container must scroll on the x axis and be
 * focusable, or contain a focusable scroller. Returns every table and code block
 * that overflows without such a container.
 */
async function collectUnscrollableOverflow(page: Page) {
  return page.evaluate(() => {
    const failures: Array<{ element: string; reason: string; content: number; box: number }> = [];
    const isScrollableX = (element: Element) => /auto|scroll/.test(window.getComputedStyle(element).overflowX);
    const isFocusable = (element: Element) => {
      const tabindex = element.getAttribute('tabindex');
      return tabindex !== null && Number(tabindex) >= 0;
    };
    const describe = (element: Element) => `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]}`;

    for (const table of Array.from(document.querySelectorAll('main table'))) {
      const wrapper = table.closest('.tableWrapper');
      const tableWidth = table.getBoundingClientRect().width;
      if (!wrapper) {
        const parentWidth = table.parentElement?.getBoundingClientRect().width ?? tableWidth;
        if (tableWidth > parentWidth + 1) {
          failures.push({ element: describe(table), reason: 'overflows without a table wrapper', content: tableWidth, box: parentWidth });
        }
        continue;
      }
      if (wrapper.scrollWidth > wrapper.clientWidth + 1) {
        if (!isScrollableX(wrapper)) {
          failures.push({ element: describe(wrapper), reason: 'table wrapper overflows but does not scroll', content: wrapper.scrollWidth, box: wrapper.clientWidth });
        } else if (!isFocusable(wrapper)) {
          failures.push({ element: describe(wrapper), reason: 'scrolling table wrapper is not keyboard focusable', content: wrapper.scrollWidth, box: wrapper.clientWidth });
        }
      }
      const main = document.querySelector('main');
      const wrapperRect = wrapper.getBoundingClientRect();
      if (main && wrapperRect.right > main.getBoundingClientRect().right + 1) {
        failures.push({ element: describe(wrapper), reason: 'table wrapper extends past the main column', content: wrapperRect.right, box: main.getBoundingClientRect().right });
      }
    }

    for (const pre of Array.from(document.querySelectorAll('main pre'))) {
      if (pre.scrollWidth > pre.clientWidth + 1) {
        const scroller = isScrollableX(pre) ? pre : null;
        if (!scroller) {
          failures.push({ element: describe(pre), reason: 'code block overflows but does not scroll', content: pre.scrollWidth, box: pre.clientWidth });
        } else if (!isFocusable(scroller)) {
          failures.push({ element: describe(pre), reason: 'scrolling code block is not keyboard focusable', content: pre.scrollWidth, box: pre.clientWidth });
        }
      }
    }
    return failures;
  });
}

// WCAG 1.4.10 Reflow: at 320 CSS px wide, content must not require scrolling in
// two dimensions. Tables and code blocks may scroll inside their own focusable
// containers; anything else that overflows fails.
test.describe('Reflow at 320 CSS px (WCAG 1.4.10)', () => {
  test.use({ viewport: { width: 320, height: 856 } });

  for (const spec of CONTENT_PAGES) {
    test(`${spec.name} has no page-level horizontal scroll and no unscrollable overflow`, async ({ page }) => {
      await visitInvariantPage(page, spec);
      await expect(page.getByRole('main')).toBeVisible();
      const overflowing = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        culprits: Array.from(document.querySelectorAll<HTMLElement>('body *'))
          .filter((element) => element.getBoundingClientRect().right > document.documentElement.clientWidth + 1
            && element.getClientRects().length > 0
            && !element.closest('.tableWrapper, pre, .docusaurus-mermaid-container, .navbar-sidebar, [class*="skipToContent"]'))
          .slice(0, 5)
          .map((element) => `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]}`),
      }));
      expect(await page.evaluate(hasNoHorizontalScroll), `page-level horizontal overflow: ${JSON.stringify(overflowing)}`).toBe(true);
      expect(await collectUnscrollableOverflow(page)).toEqual([]);
    });

    test(`${spec.name} keeps the expanded navbar search from overlapping the brand`, async ({ page }) => {
      await visitInvariantPage(page, spec);
      const input = await expandNavbarSearch(page);
      await expect(input).toBeVisible();

      const overlap = await page.evaluate(() => {
        const brand = document.querySelector('.navbar__inner .navbar__brand');
        const searchInput = document.querySelector('input.navbar__search-input');
        if (!brand || !searchInput) {
          return null;
        }
        const brandRect = brand.getBoundingClientRect();
        const inputRect = searchInput.getBoundingClientRect();
        return brandRect.right > inputRect.left && brandRect.left < inputRect.right
          && brandRect.bottom > inputRect.top && brandRect.top < inputRect.bottom;
      });
      expect(overlap, `${spec.name} should keep the navbar search from overlapping the brand at 320 CSS px`).toBe(false);
    });
  }
});

// WCAG 4.1.2: below 421 CSS px the wordmark leaves layout through the clip
// pattern so the brand link keeps its accessible name. Swapping that for
// display:none would pass every geometric check and fail only this one.
for (const width of [320, 420]) {
  test.describe(`Navbar brand accessible name at ${width} CSS px (WCAG 4.1.2)`, () => {
    test.use({ viewport: { width, height: 856 } });

    test('brand link is still reachable by its accessible name', async ({ page }) => {
      await visitInvariantPage(page, CONTENT_PAGES[0]);
      const brand = page.getByRole('banner').getByRole('link', { name: /Edge AI Platform/i });
      await expect(brand).toHaveCount(1);
      await expect(brand).toHaveAttribute('href', '/edge-ai/');
      await expect(page.locator('.navbar__inner a.navbar__brand')).toHaveAccessibleName(/Edge AI Platform/i);
    });
  });
}

// WCAG 1.4.4 Resize Text: text enlarged to 200% must not clip or force
// horizontal scrolling.
test.describe('Resize text to 200% (WCAG 1.4.4)', () => {
  for (const spec of CONTENT_PAGES) {
    test(`${spec.name} stays usable at 200% text size`, async ({ page }) => {
      await visitInvariantPage(page, spec);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      await expect(page.getByRole('main')).toBeVisible();
      expect(await page.evaluate(hasNoHorizontalScroll)).toBe(true);
      expect(await collectUnscrollableOverflow(page)).toEqual([]);
    });
  }
});
