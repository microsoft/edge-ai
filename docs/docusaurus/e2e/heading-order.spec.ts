import { test, expect } from '@playwright/test';
import { SITE_PAGES, visitInvariantPage } from './_helpers/a11yInvariants';

test.describe('Heading-order accessibility regression locks', () => {
  for (const spec of SITE_PAGES) {
    test(`${spec.name} does not skip heading levels`, async ({ page }) => {
      await visitInvariantPage(page, spec);

      const levels = await page.$$eval('h1, h2, h3, h4, h5, h6', (headings) =>
        headings.map((heading) => Number(heading.tagName.charAt(1))),
      );
      expect(levels.length, `${spec.name} should render headings`).toBeGreaterThan(0);

      let previousLevel: number | null = null;
      for (const level of levels) {
        if (previousLevel !== null) {
          expect(level, `Heading level jumped from ${previousLevel} to ${level} on ${spec.name} (${levels.join(',')})`)
            .toBeLessThanOrEqual(previousLevel + 1);
        }
        previousLevel = level;
      }
    });

    test(`${spec.name} uses real heading tags for prominent in-page and footer titles`, async ({ page }) => {
      await visitInvariantPage(page, spec);

      // A faux heading is prominent text that is not a heading, so find
      // heading-sized text and assert it carries heading semantics.
      const fauxHeadings = await page.evaluate(() => {
        const isHeadingSemantic = (element: Element) =>
          /^H[1-6]$/.test(element.tagName) || element.getAttribute('role') === 'heading';
        // Zero-width characters are not visible text; the hash-link holds only one.
        const visibleText = (element: Element) => (element.textContent ?? '').replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '');

        return Array.from(document.querySelectorAll<HTMLElement>('.theme-doc-markdown *, main *, .footer__title'))
          .filter((element) => element.getClientRects().length > 0)
          .filter((element) => element.closest('h1, h2, h3, h4, h5, h6, svg, a, button') === null)
          .filter((element) => {
            if (!visibleText(element) || element.querySelector('h1, h2, h3, h4, h5, h6, p, li, div')) {
              return false;
            }
            const computed = window.getComputedStyle(element);
            const fontSize = Number.parseFloat(computed.fontSize) || 0;
            const fontWeight = Number.parseInt(computed.fontWeight, 10) || 400;
            return fontSize >= 20 && fontWeight >= 600;
          })
          .filter((element) => !isHeadingSemantic(element))
          .map((element) => ({
            tag: element.tagName.toLowerCase(),
            className: String(element.className || '').split(' ')[0],
            text: visibleText(element).slice(0, 60),
          }));
      });

      expect(fauxHeadings, `${spec.name} renders prominent text without heading semantics: ${JSON.stringify(fauxHeadings)}`).toEqual([]);
    });
  }
});
