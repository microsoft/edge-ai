import { test, expect, type Page } from '@playwright/test';
import { openSearchWidget, waitForHydration } from './_helpers/a11yInvariants';
import { FIRST_CATEGORY } from './_helpers/sidebar';

// Locks the user-visible outcome of arrow navigation in the navbar search
// dropdown: focus stays on the combobox input while the visible highlight moves.
// search-keyboard.spec.ts covers the ARIA wiring and the footer hand-off.

async function activeState(page: Page) {
  return page.evaluate(() => {
    const input = document.querySelector('input.navbar__search-input') as HTMLInputElement | null;
    const listbox = document.querySelector('[role="listbox"]');
    // The highlight is the upstream hashed "cursor" class on options and this
    // site's own class once the roving position reaches the footer link.
    const highlighted = listbox?.querySelector('[class*="cursor"], .search-footer-active') ?? null;
    const activeId = input?.getAttribute('aria-activedescendant') ?? null;
    return {
      activeDescendant: activeId,
      highlightedText: highlighted ? (highlighted.textContent || '').trim().slice(0, 40) : null,
      highlightIsActiveDescendant: Boolean(highlighted && activeId && (highlighted.id === activeId || highlighted.querySelector(`[id="${activeId}"]`) || highlighted.closest(`[id="${activeId}"]`))),
      focusIsInput: document.activeElement === input,
    };
  });
}

test('navbar search: ArrowDown and ArrowUp move the visible highlight with focus kept on the input', async ({ page }) => {
  await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
  await waitForHydration(page);

  const input = await openSearchWidget(page);
  await input.fill('terraform');
  await page.locator('[role="listbox"]').first().waitFor({ state: 'visible', timeout: 15000 });

  const steps: Array<Record<string, unknown>> = [];
  for (let n = 0; n < 5; n += 1) {
    await input.press('ArrowDown');
    await page.waitForTimeout(120);
    steps.push({ key: `ArrowDown#${n + 1}`, ...(await activeState(page)) });
  }
  for (let n = 0; n < 2; n += 1) {
    await input.press('ArrowUp');
    await page.waitForTimeout(120);
    steps.push({ key: `ArrowUp#${n + 1}`, ...(await activeState(page)) });
  }

  const focusEscapes = steps.filter((step) => step.focusIsInput !== true).map((step) => step.key);
  expect(focusEscapes, `focus must stay on the search input while arrowing: ${focusEscapes.join(', ')}`).toEqual([]);

  const downs = steps.filter((step) => String(step.key).startsWith('ArrowDown'));
  const distinctHighlights = new Set(downs.map((step) => step.highlightedText).filter(Boolean));
  expect(distinctHighlights.size, `the visible highlight must move: ${JSON.stringify([...distinctHighlights])}`).toBeGreaterThanOrEqual(2);

  // The visible highlight and the announced active descendant must agree.
  const mismatched = steps.filter((step) => step.activeDescendant && step.highlightIsActiveDescendant !== true);
  expect(mismatched, `highlight and aria-activedescendant diverged: ${JSON.stringify(mismatched)}`).toEqual([]);

  const ups = steps.filter((step) => String(step.key).startsWith('ArrowUp'));
  expect(ups[ups.length - 1].activeDescendant, 'ArrowUp should move the active option back').toBe(downs[2].activeDescendant);
});
