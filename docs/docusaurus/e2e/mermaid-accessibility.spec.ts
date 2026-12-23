import { expect, test, type Page } from '@playwright/test';
import { waitForHydration } from './_helpers/a11yInvariants';
import {
  MERMAID_FENCES,
  MERMAID_ROUTES,
  MERMAID_SVG,
  diagramFamily,
  fencesForRoute,
  normalizeWhitespace,
  type MermaidRouteCase,
} from './_helpers/mermaid';

// The validator's source inventory is the oracle: every deployed fence must
// render through the production pipeline with the authored metadata.

// Mermaid's own parse-error output is an SVG with this role description.
const MERMAID_ERROR = '[aria-roledescription="error"], .error-icon, .error-text';

// The route with the most diagrams exercises theme and layout transitions.
const BUSIEST_ROUTE: MermaidRouteCase = [...MERMAID_ROUTES].sort((a, b) => b.diagramCount - a.diagramCount)[0];

async function captureMermaidState(page: Page, expectedCount: number) {
  const diagrams = page.locator(MERMAID_SVG);
  await expect(diagrams).toHaveCount(expectedCount, { timeout: 30000 });
  const session = await page.context().newCDPSession(page);
  const fullTree = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  const accessibilityTree = fullTree.nodes
    .filter((node) => /^graphics-document|^image$|^img$/.test(String(node.role?.value ?? '')) && node.name?.value)
    .map((node) => ({ name: String(node.name?.value ?? ''), description: String(node.description?.value ?? '') }));
  const geometry = await diagrams.evaluateAll((elements) => elements.map((element) => {
    const svg = element as SVGSVGElement;
    const container = svg.parentElement;
    const rect = svg.getBoundingClientRect();
    const containerRect = container?.getBoundingClientRect();
    const labelledBy = svg.getAttribute('aria-labelledby');
    const describedBy = svg.getAttribute('aria-describedby');
    const scrollable = container
      ? /auto|scroll/.test(window.getComputedStyle(container).overflowX) && container.scrollWidth > container.clientWidth
      : false;
    return {
      name: labelledBy ? svg.querySelector(`title[id="${labelledBy}"]`)?.textContent?.trim() ?? '' : '',
      description: describedBy ? svg.querySelector(`desc[id="${describedBy}"]`)?.textContent?.trim() ?? '' : '',
      height: rect.height,
      width: rect.width,
      labelCount: Array.from(svg.querySelectorAll('text, foreignObject'))
        .filter((label) => (label.textContent ?? '').trim().length > 0).length,
      // A diagram wider than its container is acceptable only when the container scrolls.
      notClipped: Boolean(containerRect && (scrollable || (rect.left >= containerRect.left - 1
        && rect.right <= containerRect.right + 1))),
    };
  }));
  return {
    accessibilityTree,
    documentHeight: await page.evaluate(() => document.documentElement.scrollHeight),
    geometry,
    markup: await diagrams.evaluateAll((elements) => elements.map((element) => element.outerHTML).join('\n')),
  };
}

test.describe('Mermaid accessibility', () => {
  test('the source inventory and the deployed route inventory agree', () => {
    expect(MERMAID_FENCES.length, 'the validator should find deployed Mermaid fences').toBeGreaterThan(0);
    expect(MERMAID_ROUTES.reduce((sum, route) => sum + route.diagramCount, 0)).toBe(MERMAID_FENCES.length);
    for (const route of MERMAID_ROUTES) {
      expect(fencesForRoute(route)).toHaveLength(route.diagramCount);
    }
  });

  for (const routeCase of MERMAID_ROUTES) {
    test(`${routeCase.name} renders every diagram with its authored title and description`, async ({ page }) => {
      test.setTimeout(60000);
      await page.goto(routeCase.path, { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);

      const diagrams = page.locator(MERMAID_SVG);
      await expect(diagrams).toHaveCount(routeCase.diagramCount, { timeout: 30000 });
      await expect(page.locator('pre code.language-mermaid')).toHaveCount(0);
      await expect(page.locator(`.docusaurus-mermaid-container ${MERMAID_ERROR}`)).toHaveCount(0);
      await expect(page.locator('main [role="alert"]')).toHaveCount(0);

      const fences = fencesForRoute(routeCase);
      for (const [index, fence] of fences.entries()) {
        const diagram = diagrams.nth(index);
        const context = `${routeCase.name}:${fence.startLine} (${diagramFamily(fence.source)})`;

        await expect(diagram, `${context} should render visibly`).toBeVisible();
        await expect(diagram, `${context} accessible name`).toHaveAccessibleName(normalizeWhitespace(fence.title));
        await expect(diagram, `${context} accessible description`).toHaveAccessibleDescription(normalizeWhitespace(fence.description));

        const associations = await diagram.evaluate((svg) => {
          const labelledBy = svg.getAttribute('aria-labelledby');
          const describedBy = svg.getAttribute('aria-describedby');
          return {
            title: labelledBy ? svg.querySelector(`title[id="${labelledBy}"]`)?.textContent?.trim() ?? '' : '',
            description: describedBy ? svg.querySelector(`desc[id="${describedBy}"]`)?.textContent?.trim() ?? '' : '',
            ids: [labelledBy, describedBy],
          };
        });
        expect(normalizeWhitespace(associations.title), `${context} aria-labelledby resolves to the authored title`)
          .toBe(normalizeWhitespace(fence.title));
        expect(normalizeWhitespace(associations.description), `${context} aria-describedby resolves to the authored description`)
          .toBe(normalizeWhitespace(fence.description));
        for (const id of associations.ids) {
          expect(await page.locator(`[id="${id}"]`).count(), `${context} id ${id} must be unique in the page`).toBe(1);
        }
      }
    });
  }

  test('sankey diagrams carry their comment-authored metadata', () => {
    const sankey = MERMAID_FENCES.filter((fence) => diagramFamily(fence.source).startsWith('sankey'));
    expect(sankey.length, 'the inventory should include the sankey comment-metadata diagrams').toBeGreaterThan(0);
    for (const fence of sankey) {
      expect(fence.source).toMatch(/^\s*%%\s*accTitle\s*:/m);
      expect(fence.source).toMatch(/^\s*%%\s*accDescr\s*:/m);
    }
  });

  test(`preserves accessible graphics throughout a keyboard theme transition on ${BUSIEST_ROUTE.path}`, async ({ page }) => {
    test.setTimeout(120000);
    const count = BUSIEST_ROUTE.diagramCount;
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(BUSIEST_ROUTE.path, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    const before = await captureMermaidState(page, count);
    expect(before.geometry.every(({ height, name, description, width }) =>
      height > 0 && width > 0 && name.length > 0 && description.length > 0)).toBe(true);
    const names = before.geometry.map(({ name }) => name);
    expect(before.accessibilityTree.map(({ name }) => name)).toEqual(expect.arrayContaining(names));

    await page.evaluate(() => {
      const samples = { diagramCounts: [] as number[], animationFrame: 0 };
      const sample = () => {
        samples.diagramCounts.push(document.querySelectorAll('.docusaurus-mermaid-container > svg').length);
        samples.animationFrame = requestAnimationFrame(sample);
      };
      sample();
      (globalThis as typeof globalThis & { __mermaidTransition?: typeof samples }).__mermaidTransition = samples;
    });

    const toggle = page.getByRole('button', { name: /switch between dark and light mode/i });
    await toggle.focus();
    for (let press = 0; press < 3 && (await page.locator('html').getAttribute('data-theme')) !== 'dark'; press += 1) {
      const nameBefore = await toggle.getAttribute('aria-label');
      await page.keyboard.press('Enter');
      await expect.poll(() => toggle.getAttribute('aria-label')).not.toBe(nameBefore);
    }
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('dark');
    await expect.poll(async () => page.locator(MERMAID_SVG).evaluateAll(
      (elements) => elements.map((element) => element.outerHTML).join('\n')), { timeout: 30000 }).not.toBe(before.markup);

    const after = await captureMermaidState(page, count);
    await expect(toggle, 'the theme change must not move focus').toBeFocused();
    expect(after.geometry.map(({ name }) => name)).toEqual(names);
    expect(after.geometry.map(({ description }) => description)).toEqual(before.geometry.map(({ description }) => description));
    expect(after.accessibilityTree.map(({ name }) => name)).toEqual(expect.arrayContaining(names));

    const counts = await page.evaluate(() => {
      const state = (globalThis as typeof globalThis & { __mermaidTransition?: { diagramCounts: number[]; animationFrame: number } })
        .__mermaidTransition;
      if (state) {
        cancelAnimationFrame(state.animationFrame);
      }
      return state?.diagramCounts ?? [];
    });
    expect(counts.length).toBeGreaterThan(0);
    expect(Math.min(...counts), 'no diagram may disappear while the theme re-renders').toBe(count);
  });

  test('keeps every Mermaid route intact across adaptive states', async ({ browser }) => {
    test.setTimeout(240000);
    const states = [
      { name: '320 CSS pixels', viewport: { width: 320, height: 856 }, deviceScaleFactor: 1 },
      { name: '200% browser zoom', viewport: { width: 640, height: 384 }, deviceScaleFactor: 2 },
      { name: 'WCAG text spacing', viewport: { width: 1280, height: 768 }, deviceScaleFactor: 1, textSpacing: true },
    ];
    for (const state of states) {
      const context = await browser.newContext({ viewport: state.viewport, deviceScaleFactor: state.deviceScaleFactor });
      const page = await context.newPage();
      try {
        for (const route of MERMAID_ROUTES) {
          await page.goto(route.path, { waitUntil: 'domcontentloaded' });
          await waitForHydration(page);
          if (state.textSpacing) {
            await page.addStyleTag({
              content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }',
            });
          }
          const captured = await captureMermaidState(page, route.diagramCount);
          const label = `${state.name} on ${route.path}`;
          expect(captured.geometry.every(({ height, width }) => height > 0 && width > 0), `${label} rendered size`).toBe(true);
          expect(captured.geometry.filter(({ notClipped }) => !notClipped).map(({ name }) => name), `${label} clipped diagrams`).toEqual([]);
          expect(captured.geometry.every(({ labelCount }) => labelCount > 0), `${label} rendered labels`).toBe(true);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
            `${label} document-level horizontal scrolling`).toBe(true);
        }
      } finally {
        await context.close();
      }
    }
  });
});
