import { test, expect, type Page } from '@playwright/test';
import { SITE_PAGES, openSearchWidget, visitInvariantPage, waitForHydration } from './_helpers/a11yInvariants';
import { contrastRatioOf, measureTextPaint, minimumContrastFor, worstContrast, composite, contrastRatio, parseColor } from './_helpers/contrast';
import { MERMAID_FENCES, MERMAID_ROUTES, MERMAID_SVG, diagramFamily } from './_helpers/mermaid';
import { FIRST_CATEGORY } from './_helpers/sidebar';

const THEMES = ['light', 'dark'] as const;

async function expectTextContrast(page: Page, selector: string, context: string, pseudoElement?: string): Promise<void> {
  const paint = await measureTextPaint(page, selector, pseudoElement);
  expect(paint.found, `${context}: ${selector} must be present`).toBe(true);
  const ratio = worstContrast(paint);
  const minimum = minimumContrastFor(paint);
  expect(ratio, `${context} (${selector}${pseudoElement ?? ''}) is ${ratio.toFixed(2)}:1, below SC 1.4.3 ${minimum}:1`)
    .toBeGreaterThanOrEqual(minimum);
}

interface MermaidContrastMeasurement {
  route: string;
  theme: 'light' | 'dark';
  category: 'text' | 'edge' | 'arrowhead' | 'node-border' | 'meaningful-shape';
  element: string;
  paint: 'fill' | 'stroke' | 'color';
  foreground: string;
  background: string;
  /** Opacity of the shape that supplies `background`, composited over `backdrop`. */
  backgroundOpacity?: number;
  backdrop?: string;
  opacity: number;
  threshold: number;
  ratio: number | null;
  status: 'measured' | 'manual-review';
  reason?: string;
}

async function measureMermaidSvgContrast(
  page: Page,
  route: string,
  theme: 'light' | 'dark',
): Promise<MermaidContrastMeasurement[]> {
  const raw = await page.locator(MERMAID_SVG).evaluateAll((svgs) => {
    type RawMeasurement = Omit<MermaidContrastMeasurement, 'route' | 'theme' | 'ratio' | 'status'>;
    const records: RawMeasurement[] = [];
    const colorIsAmbiguous = (value: string) => !value || value === 'none' || /url\(|gradient|pattern/i.test(value);
    const opacityOf = (element: Element, paint: 'fill' | 'stroke' | 'color') => {
      let opacity = 1;
      for (let current: Element | null = element; current && current !== document.body; current = current.parentElement) {
        opacity *= Number.parseFloat(window.getComputedStyle(current).opacity || '1');
      }
      const style = window.getComputedStyle(element);
      const paintOpacity = paint === 'fill' ? style.fillOpacity : paint === 'stroke' ? style.strokeOpacity : '1';
      return opacity * Number.parseFloat(paintOpacity || '1');
    };
    const pageBackground = (svg: Element) => {
      for (let current: Element | null = svg.parentElement; current; current = current.parentElement) {
        const style = window.getComputedStyle(current);
        if (style.backgroundImage && style.backgroundImage !== 'none') {
          return { color: '', reason: 'effective background uses an image or gradient' };
        }
        if (style.backgroundColor && !['rgba(0, 0, 0, 0)', 'transparent'].includes(style.backgroundColor)) {
          return { color: style.backgroundColor };
        }
      }
      return { color: 'rgb(255, 255, 255)' };
    };
    const elementName = (element: Element) => {
      const id = element.id ? `#${element.id}` : '';
      const classes = element.getAttribute('class')?.trim().split(/\s+/).slice(0, 2).join('.') ?? '';
      const text = (element.textContent ?? '').trim().slice(0, 30);
      return `${element.tagName.toLowerCase()}${id}${classes ? `.${classes}` : ''}${text ? ` "${text}"` : ''}`;
    };
    const add = (
      element: Element,
      category: RawMeasurement['category'],
      paint: RawMeasurement['paint'],
      background: { color: string; reason?: string; opacity?: number; backdrop?: string },
    ) => {
      const style = window.getComputedStyle(element);
      const foreground = paint === 'color' ? style.color : paint === 'fill' ? style.fill : style.stroke;
      const fontSize = Number.parseFloat(style.fontSize || '0');
      const fontWeight = Number.parseInt(style.fontWeight || '400', 10);
      const largeText = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      records.push({
        background: background.color,
        backgroundOpacity: background.opacity,
        backdrop: background.backdrop,
        category,
        element: elementName(element),
        foreground,
        opacity: opacityOf(element, paint),
        paint,
        reason: background.reason ?? (colorIsAmbiguous(foreground) ? 'paint uses a gradient, pattern, or unresolved value' : undefined),
        threshold: category === 'text' ? (largeText ? 3 : 4.5) : 3,
      });
    };
    // A text halo (stroke painted under the fill) is the glyphs' immediate background.
    const haloOf = (element: Element): string | null => {
      if (!(element instanceof SVGElement)) {
        return null;
      }
      const style = window.getComputedStyle(element);
      const solid = !colorIsAmbiguous(style.stroke) && style.stroke !== 'rgba(0, 0, 0, 0)';
      return solid && style.paintOrder.startsWith('stroke') && Number.parseFloat(style.strokeWidth) >= 2
        && Number.parseFloat(style.strokeOpacity || '1') === 1 ? style.stroke : null;
    };
    // The text's backdrop is the topmost filled shape painted before it whose fill
    // covers the text's center, not merely a shape that shares an ancestor (a legend
    // swatch sits beside its label, not behind it).
    const shapeBehind = (svg: Element, element: Element): Element | null => {
      const box = element.getBoundingClientRect();
      const center = new DOMPoint(box.left + box.width / 2, box.top + box.height / 2);
      let behind: Element | null = null;
      for (const shape of Array.from(svg.querySelectorAll('rect, polygon, circle, ellipse, path'))) {
        if (!(shape.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)
          || shape.closest('defs, marker, clipPath, mask, pattern')
          || !(shape instanceof SVGGeometryElement)) {
          continue;
        }
        const fill = window.getComputedStyle(shape).fill;
        const matrix = shape.getScreenCTM();
        if (fill === 'none' || fill === 'rgba(0, 0, 0, 0)' || !matrix) {
          continue;
        }
        if (shape.isPointInFill(center.matrixTransform(matrix.inverse()))) {
          behind = shape;
        }
      }
      return behind;
    };
    const htmlBackground = (element: Element): string | null => {
      if (element instanceof SVGElement) {
        return null;
      }
      for (let current: Element | null = element; current && !(current instanceof SVGElement); current = current.parentElement) {
        const color = window.getComputedStyle(current).backgroundColor;
        if (color && !['rgba(0, 0, 0, 0)', 'transparent'].includes(color)) {
          return color;
        }
      }
      return null;
    };

    for (const svg of svgs) {
      const baseBackground = pageBackground(svg);
      const textElements = Array.from(svg.querySelectorAll('text, foreignObject span, foreignObject div, foreignObject p'))
        .filter((element) => {
          if ((element.textContent ?? '').trim().length === 0 || element.querySelector('span, div, p, tspan')) {
            return false;
          }
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        });
      for (const element of textElements) {
        const halo = haloOf(element);
        const shape = halo ? null : shapeBehind(svg, element);
        const shapeFill = shape ? window.getComputedStyle(shape).fill : '';
        let background: { color: string; reason?: string; opacity?: number; backdrop?: string } = baseBackground;
        if (halo) {
          background = { color: halo };
        } else if (shape) {
          background = colorIsAmbiguous(shapeFill)
            ? { color: '', reason: 'the shape behind the text uses a gradient or pattern fill' }
            : { color: shapeFill, opacity: opacityOf(shape, 'fill'), backdrop: baseBackground.color };
        }
        // HTML labels inside a foreignObject can paint their own background (edge labels).
        const labelBackground = htmlBackground(element);
        if (labelBackground && !background.reason) {
          background = { color: labelBackground, backdrop: shape ? shapeFill : baseBackground.color };
        }
        add(element, 'text', element instanceof SVGElement ? 'fill' : 'color', background);
      }

      const edgeElements = new Set(Array.from(svg.querySelectorAll(
        'path.flowchart-link, .edgePath path, path.relationshipLine, path.transition',
      )));
      for (const element of edgeElements) {
        add(element, 'edge', 'stroke', baseBackground);
        const markerId = element.getAttribute('marker-end')?.match(/url\(["']?#([^"')]+)["']?\)/)?.[1];
        const markerElement = markerId ? svg.querySelector(`#${CSS.escape(markerId)} path, #${CSS.escape(markerId)} polygon`) : null;
        if (markerElement) {
          const markerStyle = window.getComputedStyle(markerElement);
          add(markerElement, 'arrowhead', markerStyle.fill !== 'none' ? 'fill' : 'stroke', baseBackground);
        }
      }

      const nodeShapes = new Set(Array.from(svg.querySelectorAll(
        '.node rect, .node polygon, .node circle, .node ellipse, .entityBox, .stateGroup rect',
      )));
      for (const shape of nodeShapes) {
        const fill = window.getComputedStyle(shape).fill;
        add(shape, 'node-border', 'stroke', !colorIsAmbiguous(fill) ? { color: fill } : baseBackground);
      }

      for (const shape of new Set(Array.from(svg.querySelectorAll('.cluster > rect, path.pieCircle, .sankey rect, rect.task')))) {
        add(shape, 'meaningful-shape', 'fill', {
          color: baseBackground.color,
          reason: 'whether a category fill conveys meaning requires qualified color-independence review',
        });
      }
    }
    return records;
  });

  return raw.map((measurement) => {
    const fg = parseColor(measurement.foreground);
    let bg = parseColor(measurement.background);
    const backdrop = measurement.backdrop ? parseColor(measurement.backdrop) : null;
    if (bg && backdrop && backdrop.a === 1) {
      bg = composite({ ...bg, a: bg.a * (measurement.backgroundOpacity ?? 1) }, backdrop);
    }
    if (measurement.reason || !fg || !bg || bg.a < 1) {
      return {
        ...measurement,
        route,
        theme,
        ratio: null,
        status: 'manual-review' as const,
        reason: measurement.reason ?? 'transparency or compositing could not be resolved against an opaque background',
      };
    }
    const effective = composite({ ...fg, a: fg.a * measurement.opacity }, bg);
    return { ...measurement, route, theme, ratio: contrastRatio(effective, bg), status: 'measured' as const };
  });
}

test.describe('Contrast measurement gates', () => {
  for (const pageCase of SITE_PAGES) {
    test(`${pageCase.name} keeps links visually distinct without relying on color alone`, async ({ page }) => {
      await visitInvariantPage(page, pageCase);

      // SC 1.4.1 targets links inside blocks of text; heading anchors, cards, and
      // buttons are distinguished by non-color affordances.
      const proseLinks = page.locator('.markdown a:not(.hash-link):not([class*="card"]):not([class*="button"])');
      const count = await proseLinks.count();
      test.skip(count === 0, 'No in-content prose links on this page.');

      const offenders = await proseLinks.evaluateAll((elements) =>
        elements
          .map((element) => {
            const computed = window.getComputedStyle(element);
            const parent = element.parentElement ? window.getComputedStyle(element.parentElement) : null;
            const underlined = /underline/i.test(computed.textDecorationLine);
            const weightDelta = parent
              ? Math.abs(Number.parseInt(computed.fontWeight || '400', 10) - Number.parseInt(parent.fontWeight || '400', 10))
              : 0;
            const styleDelta = parent ? computed.fontStyle !== parent.fontStyle : false;
            return underlined || weightDelta >= 300 || styleDelta
              ? null
              : { text: (element.textContent || '').trim().slice(0, 40), decoration: computed.textDecorationLine };
          })
          .filter(Boolean),
      );
      expect(offenders, `${pageCase.name} has prose links distinguished by color alone: ${JSON.stringify(offenders)}`).toEqual([]);
    });
  }

  for (const theme of THEMES) {
    test(`navbar search input text and placeholder meet SC 1.4.3 in ${theme} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/edge-ai/', { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      await expectTextContrast(page, '.navbar__search-input', `${theme} search input text`);
      await expectTextContrast(page, '.navbar__search-input', `${theme} search placeholder`, '::placeholder');

      // SC 1.4.11: the field boundary is the only cue that the input is a field.
      const border = await page.locator('.navbar__search-input').first().evaluate((input) => {
        const style = window.getComputedStyle(input);
        let surface = 'rgb(255, 255, 255)';
        for (let current = input.parentElement; current; current = current.parentElement) {
          const bg = window.getComputedStyle(current).backgroundColor;
          if (bg && !/rgba\([^)]*,\s*0\)$/.test(bg)) {
            surface = bg;
            break;
          }
        }
        return { border: style.borderTopColor, surface };
      });
      expect(contrastRatioOf(border.border, border.surface), `${theme} search field border against the navbar`)
        .toBeGreaterThanOrEqual(3);
    });

    test(`selected search result and its matched term meet SC 1.4.3 in ${theme} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(FIRST_CATEGORY.landingRoute, { waitUntil: 'domcontentloaded' });
      await waitForHydration(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      const searchInput = await openSearchWidget(page);
      await searchInput.fill('getting');
      await expect(page.locator('[role="listbox"] [role="option"]').first()).toBeVisible({ timeout: 15000 });
      await searchInput.press('ArrowDown');
      await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);

      await expectTextContrast(page, '[role="option"][aria-selected="true"]', `${theme} selected search result`);
      expect(
        await page.locator('[role="option"][aria-selected="true"] mark').count(),
        'the query should highlight a matched term inside the selected option',
      ).toBeGreaterThan(0);
      await expectTextContrast(page, '[role="option"][aria-selected="true"] mark', `${theme} selected matched term`);

      // SC 1.4.1: the match differs from neighbouring option text by more than color.
      const distinction = await page.evaluate(() => {
        const markNode = document.querySelector('[role="option"][aria-selected="true"] mark');
        if (!markNode?.parentElement) {
          return null;
        }
        const markStyle = window.getComputedStyle(markNode);
        const parentStyle = window.getComputedStyle(markNode.parentElement);
        return {
          weight: [markStyle.fontWeight, parentStyle.fontWeight],
          decoration: [markStyle.textDecorationLine, parentStyle.textDecorationLine],
          style: [markStyle.fontStyle, parentStyle.fontStyle],
        };
      });
      expect(distinction, 'the selected option should contain a matched term').not.toBeNull();
      const differs = Object.values(distinction!).some(([mark, sibling]) => mark !== sibling);
      expect(differs, `the matched term must differ by a non-color property: ${JSON.stringify(distinction)}`).toBe(true);
    });
  }

  test('measures Mermaid text and required graphical contrast on every Mermaid route in both themes', async ({ page }, testInfo) => {
    test.setTimeout(240000);
    const measurements: MermaidContrastMeasurement[] = [];

    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      for (const route of MERMAID_ROUTES) {
        await page.goto(route.path, { waitUntil: 'domcontentloaded' });
        await waitForHydration(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator(MERMAID_SVG)).toHaveCount(route.diagramCount, { timeout: 30000 });
        measurements.push(...await measureMermaidSvgContrast(page, route.path, theme));
        // Sankey labels overlap translucent link bands; the halo is what makes the page
        // background (measured above) their effective background.
        const unhaloed = await page.locator(`${MERMAID_SVG}[aria-roledescription="sankey"] .node-labels text`).evaluateAll(
          (labels) => labels.filter((label) => {
            let backdrop = 'rgb(255, 255, 255)';
            for (let current = label.closest('svg')?.parentElement ?? null; current; current = current.parentElement) {
              const color = window.getComputedStyle(current).backgroundColor;
              if (color && !['rgba(0, 0, 0, 0)', 'transparent'].includes(color)) {
                backdrop = color;
                break;
              }
            }
            const style = window.getComputedStyle(label);
            return !(style.paintOrder.startsWith('stroke') && Number.parseFloat(style.strokeWidth) >= 2 && style.stroke === backdrop);
          }).map((label) => (label.textContent ?? '').trim()),
        );
        expect(unhaloed, `${theme} ${route.path} sankey labels without a page-background halo`).toEqual([]);
      }
    }

    await testInfo.attach('mermaid-contrast-measurements', {
      body: Buffer.from(JSON.stringify(measurements, null, 2)),
      contentType: 'application/json',
    });

    const measured = measurements.filter((measurement) => measurement.status === 'measured');
    const failures = measured.filter((measurement) => measurement.ratio! < measurement.threshold);
    const categories = new Set(measured.map((measurement) => measurement.category));
    const families = new Set(MERMAID_FENCES.map((fence) => diagramFamily(fence.source)));
    expect(measured.length, 'real Mermaid output should produce inspectable paint pairs').toBeGreaterThan(0);
    expect(categories.has('text'), 'Mermaid text must be measured').toBe(true);
    if (families.has('flowchart') || families.has('graph')) {
      expect(categories.has('edge'), 'flowchart edges must be measured').toBe(true);
      expect(categories.has('node-border'), 'flowchart node borders must be measured').toBe(true);
    }
    expect(failures, `Measured Mermaid contrast failures: ${JSON.stringify(failures, null, 2)}`).toEqual([]);
  });
});
