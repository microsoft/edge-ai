import { test, expect, type Page } from '@playwright/test';
import { CONTENT_PAGES, visitInvariantPage } from './_helpers/a11yInvariants';

// WCAG 1.4.12 Text Spacing: with the four user overrides applied, no text may
// be clipped or overlap other text.
const TEXT_SPACING_OVERRIDES = `
  * {
    line-height: 1.5 !important;
    letter-spacing: 0.12em !important;
    word-spacing: 0.16em !important;
  }
  p {
    margin-bottom: 2em !important;
  }
`;

// Home, every route class with distinct chrome, and the dense content pages.
const SPACING_PAGES = CONTENT_PAGES.filter((spec) =>
  spec.path === '/edge-ai/' || !spec.section || spec.name === 'getting-started');

interface SpacingDefect {
  kind: 'clipped' | 'truncated' | 'overlap';
  element: string;
  detail: string;
}

async function collectSpacingDefects(page: Page): Promise<SpacingDefect[]> {
  return page.evaluate(() => {
    const defects: Array<{ kind: 'clipped' | 'truncated' | 'overlap'; element: string; detail: string }> = [];
    const describe = (element: Element) =>
      `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]} "${(element.textContent ?? '').trim().slice(0, 40)}"`;
    const isRendered = (element: Element) => {
      const style = window.getComputedStyle(element);
      return element.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    // Visually hidden text uses a 1px clip by design.
    const isVisuallyHidden = (element: Element) => {
      for (let current: Element | null = element; current; current = current.parentElement) {
        const rect = current.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) {
          return true;
        }
      }
      return false;
    };
    const hasOwnText = (element: Element) => Array.from(element.childNodes)
      .some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').replace(/[\s\u200b]/g, '').length > 0);
    const scope = Array.from(document.querySelectorAll('header *, main *, [role="main"] *, footer *, section[aria-labelledby] *'))
      .filter((element) => !element.closest('svg, .navbar-sidebar, [class*="skipToContent"], pre, .dropdown__menu'));

    for (const element of scope) {
      if (!isRendered(element) || isVisuallyHidden(element)) {
        continue;
      }
      const style = window.getComputedStyle(element);
      const clipsX = /hidden|clip/.test(style.overflowX);
      const clipsY = /hidden|clip/.test(style.overflowY);
      const containsText = (element.textContent ?? '').trim().length > 0;
      if (containsText && clipsY && element.scrollHeight > element.clientHeight + 1) {
        defects.push({ kind: 'clipped', element: describe(element), detail: `content ${element.scrollHeight}px in a ${element.clientHeight}px box` });
      }
      if (containsText && clipsX && element.scrollWidth > element.clientWidth + 1) {
        defects.push({
          kind: style.textOverflow === 'ellipsis' ? 'truncated' : 'clipped',
          element: describe(element),
          detail: `content ${element.scrollWidth}px in a ${element.clientWidth}px box`,
        });
      }
    }

    // Overlap between the rendered text of blocks that are not nested in each other.
    // Text-node line boxes are compared, not element boxes: padding is not text, and the
    // bounding box of an inline that wraps spans lines it does not occupy.
    const blocks = scope.filter((element) => {
      if (!isRendered(element) || isVisuallyHidden(element) || !hasOwnText(element)) {
        return false;
      }
      const display = window.getComputedStyle(element).display;
      return !display.startsWith('inline') || element.matches('a, button, label, span.breadcrumbs__link');
    });
    const textRects = (element: Element): DOMRect[] => Array.from(element.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').replace(/[\s\u200b]/g, '').length > 0)
      .flatMap((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
      });
    const rects = blocks.map((element) => {
      const style = window.getComputedStyle(element);
      const paintsBox = !['rgba(0, 0, 0, 0)', 'transparent'].includes(style.backgroundColor) || style.backgroundImage !== 'none';
      return {
        element,
        rects: textRects(element),
        // A box with its own background hides any other text it covers.
        boxes: paintsBox ? Array.from(element.getClientRects()) : [],
      };
    });
    const overlaps = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    const collides = (from: DOMRect[], to: DOMRect[]) => from.some((rectA) => to.some((rectB) => overlaps(rectA, rectB)));
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        if (a.element.contains(b.element) || b.element.contains(a.element)) {
          continue;
        }
        if (collides(a.rects, b.rects) || collides(a.rects, b.boxes) || collides(b.rects, a.boxes)) {
          defects.push({ kind: 'overlap', element: describe(a.element), detail: `overlaps ${describe(b.element)}` });
        }
      }
    }
    return defects;
  });
}

test.describe('Text spacing (WCAG 1.4.12)', () => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    test.describe(`at ${viewport.width} CSS px`, () => {
      test.use({ viewport });

      for (const spec of SPACING_PAGES) {
        test(`${spec.name} shows all text without clipping or overlap`, async ({ page }) => {
          await visitInvariantPage(page, spec);
          await page.addStyleTag({ content: TEXT_SPACING_OVERRIDES });
          // The overrides must actually apply, or the check below measures nothing.
          const measureSpacing = (element: Element) => {
            const style = window.getComputedStyle(element);
            const fontSize = Number.parseFloat(style.fontSize);
            return {
              lineHeight: Number.parseFloat(style.lineHeight) / fontSize,
              letterSpacing: Number.parseFloat(style.letterSpacing) / fontSize,
              wordSpacing: Number.parseFloat(style.wordSpacing) / fontSize,
              marginBottom: Number.parseFloat(style.marginBottom) / fontSize,
            };
          };
          const applied = await page.locator('h1:visible').first().evaluate(measureSpacing);
          expect(applied.lineHeight).toBeCloseTo(1.5, 1);
          expect(applied.letterSpacing).toBeCloseTo(0.12, 2);
          expect(applied.wordSpacing).toBeCloseTo(0.16, 2);
          // The paragraph-spacing override needs a paragraph; a page without one has nothing it can affect.
          const paragraphs = page.locator('p:visible');
          if (await paragraphs.count() > 0) {
            expect((await paragraphs.first().evaluate(measureSpacing)).marginBottom).toBeCloseTo(2, 1);
          } else {
            test.info().annotations.push({ type: 'note', description: `${spec.name} renders no paragraph; paragraph spacing not applicable` });
          }

          const defects = await collectSpacingDefects(page);
          expect(defects, `${spec.name} text-spacing defects: ${JSON.stringify(defects, null, 2)}`).toEqual([]);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
            `${spec.name} must not scroll horizontally with text spacing applied`).toBe(true);
        });
      }
    });
  }
});
