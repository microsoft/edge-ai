import type { Page } from '@playwright/test';

const MIN_TARGET_SIZE = 24;

/**
 * Reports interactive targets that fail WCAG 2.5.8 Target Size (Minimum).
 *
 * A target passes when it is at least 24 by 24 CSS pixels, or when a 24 CSS pixel
 * diameter circle centered on its rendered (unclipped) box intersects no other
 * target and no other undersized target's circle. Inline text links are exempt.
 */
export async function collectTargetSizeViolations(page: Page): Promise<string[]> {
  return await page.evaluate((minTargetSize) => {
    interface Candidate {
      tagName: string;
      text: string;
      rect: DOMRect;
      /** The part of the target its clipping ancestors leave rendered. */
      visible: DOMRect;
      undersized: boolean;
    }

    const normalizeText = (value: string | null | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim();

    const isInlineException = (element: Element): boolean => {
      const tagName = element.tagName.toLowerCase();
      const display = window.getComputedStyle(element).display;
      const isInlineDisplay = ['inline', 'inline-block', 'inline-flex', 'inline-grid'].includes(display);
      const hasText = normalizeText(element.textContent ?? element.getAttribute('aria-label')) !== '';
      return (
        tagName === 'a' &&
        isInlineDisplay &&
        hasText &&
        !element.closest('nav, ul, ol, aside, .table-of-contents, .menu')
      );
    };

    const candidates: Candidate[] = [];
    // A target scrolled out of an overflow container is not rendered where its layout
    // box says (a long sidebar list runs under the footer in layout coordinates), so
    // spacing is measured against the part of each target its clipping ancestors show.
    const visibleRect = (element: Element): DOMRect | null => {
      let { left, top, right, bottom } = element.getBoundingClientRect();
      for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const style = window.getComputedStyle(ancestor);
        const clipsX = style.overflowX !== 'visible';
        const clipsY = style.overflowY !== 'visible';
        if (clipsX || clipsY) {
          const clip = ancestor.getBoundingClientRect();
          if (clipsX) {
            left = Math.max(left, clip.left);
            right = Math.min(right, clip.right);
          }
          if (clipsY) {
            top = Math.max(top, clip.top);
            bottom = Math.min(bottom, clip.bottom);
          }
        }
        if (style.position === 'fixed') {
          break;
        }
      }
      return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null;
    };
    for (const element of Array.from(
      document.querySelectorAll<HTMLElement>('a, button, [role="button"], input, select, textarea'),
    )) {
      const style = window.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        continue;
      }
      if (element.getAttribute('aria-hidden') === 'true' || (element as HTMLButtonElement).disabled) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || isInlineException(element)) {
        continue;
      }
      const visible = visibleRect(element);
      if (!visible) {
        continue;
      }
      candidates.push({
        tagName: element.tagName.toLowerCase(),
        text: normalizeText(element.textContent ?? element.getAttribute('aria-label')),
        rect,
        visible,
        undersized: Math.round(rect.width) < minTargetSize || Math.round(rect.height) < minTargetSize,
      });
    }

    const radius = minTargetSize / 2;
    const center = (rect: DOMRect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
    const circleIntersectsRect = (c: { x: number; y: number }, rect: DOMRect): boolean => {
      const nearestX = Math.max(rect.left, Math.min(c.x, rect.right));
      const nearestY = Math.max(rect.top, Math.min(c.y, rect.bottom));
      return Math.hypot(c.x - nearestX, c.y - nearestY) < radius;
    };

    const violations: string[] = [];
    for (const candidate of candidates) {
      if (!candidate.undersized) {
        continue;
      }
      const c = center(candidate.visible);
      const conflicts = candidates.some((other) => {
        if (other === candidate) {
          return false;
        }
        if (circleIntersectsRect(c, other.visible)) {
          return true;
        }
        if (!other.undersized) {
          return false;
        }
        const o = center(other.visible);
        return Math.hypot(c.x - o.x, c.y - o.y) < minTargetSize;
      });
      if (conflicts) {
        violations.push(
          `${candidate.tagName}:${candidate.text || '<empty>'}:${Math.round(candidate.rect.width)}x${Math.round(candidate.rect.height)}`,
        );
      }
    }
    return violations;
  }, MIN_TARGET_SIZE);
}
