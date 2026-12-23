import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { measureTextPaint, minimumContrastFor, worstContrast } from './contrast';

type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>;
type AxeResult = AxeResults['incomplete'][number];
type AxeNode = AxeResult['nodes'][number];

/** Every spec scans against the same WCAG 2.2 A/AA rule set plus axe best practices. */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

export interface IncompleteAllowance {
  /** Why axe cannot decide these nodes, and what decides them instead. */
  reason: string;
  /** axe check `messageKey` values this allowance covers; any other key fails. */
  messageKeys: readonly string[];
  /** When set, only nodes inside an element matching this selector are covered. */
  within?: string;
  /** When true, each covered node is re-measured here and must meet SC 1.4.3. */
  remeasureContrast?: boolean;
}

/**
 * The single allowlist for axe `incomplete` ("needs review") results. Any
 * incomplete node not covered by an entry here fails the scan. Entries are
 * scoped by rule and by the axe message key that explains why axe could not
 * decide, and either re-measure the node in this helper or name the spec that
 * measures it deterministically.
 */
export const INCOMPLETE_ALLOWLIST: Readonly<Record<string, readonly IncompleteAllowance[]>> = {
  'color-contrast': [
    {
      reason:
        'axe does not compute contrast over CSS gradients (the home hero). The text is re-measured '
        + 'against every gradient color stop and must meet SC 1.4.3 at the worst stop; '
        + 'home-hero.spec.ts additionally holds hero text to 7:1.',
      messageKeys: ['bgImage', 'bgGradient'],
      remeasureContrast: true,
    },
    {
      reason:
        'axe gives up when a text box overlaps a sibling box (inline code padding, long sidebar '
        + 'lists scrolled under the fixed navbar). The text is re-measured against its own '
        + 'background stack and must meet SC 1.4.3.',
      messageKeys: ['elmPartiallyObscured', 'elmPartiallyObscuring'],
      remeasureContrast: true,
    },
    {
      reason:
        'axe cannot resolve a background for text inside an SVG (Mermaid diagrams). Every Mermaid '
        + 'route from the validator inventory is measured paint pair by paint pair in both themes '
        + 'by contrast.spec.ts.',
      messageKeys: ['imgNode'],
      within: '.docusaurus-mermaid-container',
    },
    {
      reason:
        'axe declines to rate text of one or two characters (shortTextContent) because it may be an '
        + 'icon glyph rather than text. Inside Mermaid these are numeric xychart axis ticks, which '
        + 'contrast.spec.ts measures paint pair by paint pair in both themes.',
      messageKeys: ['shortTextContent'],
      within: '.docusaurus-mermaid-container',
    },
    {
      reason:
        'Sankey node labels are drawn over translucent gradient link bands, so axe cannot resolve a '
        + 'single background (bgOverlap). Each label is isolated from the bands by a page-background '
        + 'halo; contrast.spec.ts asserts the halo and measures every label against it in both themes.',
      messageKeys: ['bgOverlap'],
      within: '.docusaurus-mermaid-container svg[aria-roledescription="sankey"] .node-labels',
    },
  ],
};

export interface AxeScope {
  include?: string | string[];
  exclude?: string | string[];
}

type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

export async function runAxe(page: Page, scope: AxeScope = {}): Promise<AxeResults> {
  // @axe-core/playwright resolves its own playwright-core copy, so the Page types are nominally distinct.
  let builder = new AxeBuilder({ page: page as unknown as AxePage }).withTags(WCAG_TAGS);
  for (const selector of [scope.include ?? []].flat()) {
    builder = builder.include(selector);
  }
  for (const selector of [scope.exclude ?? []].flat()) {
    builder = builder.exclude(selector);
  }
  return await builder.analyze();
}

function messageKeysOf(node: AxeNode): string[] {
  return [...node.any, ...node.all, ...node.none]
    .map((check) => (check.data as { messageKey?: string } | null)?.messageKey)
    .filter((key): key is string => typeof key === 'string');
}

function summarize(results: AxeResult[]): string {
  return JSON.stringify(
    results.map((result) => ({
      id: result.id,
      impact: result.impact,
      help: result.help,
      nodes: result.nodes.slice(0, 5).map((node) => ({
        target: node.target,
        summary: node.failureSummary,
        messageKeys: messageKeysOf(node),
      })),
    })),
    null,
    2,
  );
}

function singleSelector(node: AxeNode): string | null {
  return node.target.length === 1 && typeof node.target[0] === 'string' ? node.target[0] : null;
}

/** Returns one entry per incomplete node that the allowlist does not cover. */
async function uncoveredIncomplete(page: Page, results: AxeResult[]): Promise<string[]> {
  const uncovered: string[] = [];
  const scoped: Array<{ label: string; selector: string; within: string }> = [];
  const remeasure: Array<{ label: string; selector: string }> = [];

  for (const result of results) {
    for (const node of result.nodes) {
      const label = `${result.id} ${JSON.stringify(node.target)}`;
      const keys = messageKeysOf(node);
      const allowance = (INCOMPLETE_ALLOWLIST[result.id] ?? []).find(
        (entry) => keys.length > 0 && keys.every((key) => entry.messageKeys.includes(key)),
      );
      const selector = singleSelector(node);
      if (!allowance) {
        uncovered.push(`${label}: no allowance for message keys ${JSON.stringify(keys)}`);
      } else if (!selector) {
        uncovered.push(`${label}: node target does not resolve to a single selector`);
      } else {
        if (allowance.within) {
          scoped.push({ label, selector, within: allowance.within });
        }
        if (allowance.remeasureContrast) {
          remeasure.push({ label, selector });
        }
      }
    }
  }

  const outside = await page.evaluate(
    (entries) => entries.filter(({ selector, within }) => !document.querySelector(selector)?.closest(within)),
    scoped,
  );
  uncovered.push(...outside.map(({ label, within }) => `${label}: node is outside ${within}`));

  for (const { label, selector } of remeasure) {
    const paint = await measureTextPaint(page, selector);
    if (!paint.found) {
      uncovered.push(`${label}: node is no longer in the document`);
      continue;
    }
    const ratio = worstContrast(paint);
    const minimum = minimumContrastFor(paint);
    if (ratio < minimum) {
      uncovered.push(`${label}: re-measured contrast ${ratio.toFixed(2)}:1 is below ${minimum}:1 for "${paint.text}"`);
    }
  }
  return uncovered;
}

/** Asserts zero violations and zero incomplete nodes outside the allowlist, attaching the raw incomplete set. */
export async function expectNoAxeFindings(
  page: Page,
  results: AxeResults,
  testInfo: TestInfo,
  label = 'axe',
): Promise<void> {
  await testInfo.attach(`${label}-incomplete`, {
    body: JSON.stringify(results.incomplete, null, 2),
    contentType: 'application/json',
  });
  expect(results.violations, `${label} violations:\n${summarize(results.violations)}`).toEqual([]);

  const unreviewed = await uncoveredIncomplete(page, results.incomplete);
  expect(
    unreviewed,
    `${label} incomplete results are not covered by INCOMPLETE_ALLOWLIST:\n${unreviewed.join('\n')}`,
  ).toEqual([]);
}

/** Runs a scan and applies {@link expectNoAxeFindings}. */
export async function expectAxeClean(
  page: Page,
  testInfo: TestInfo,
  scope: AxeScope = {},
  label = 'axe',
): Promise<void> {
  await expectNoAxeFindings(page, await runAxe(page, scope), testInfo, label);
}
