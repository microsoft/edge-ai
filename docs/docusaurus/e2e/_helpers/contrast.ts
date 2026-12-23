import type { Page } from '@playwright/test';

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };

export function parseColor(color: string): Rgba | null {
  const match = color.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i);
  if (!match) {
    return null;
  }
  const alpha = match[4] === undefined
    ? 1
    : match[4].endsWith('%') ? Number.parseFloat(match[4]) / 100 : Number(match[4]);
  return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]), a: alpha };
}

/** Source-over compositing of a possibly translucent color onto an opaque backdrop. */
export function composite(top: Rgba, backdrop: Rgba): Rgba {
  const alpha = Math.max(0, Math.min(1, top.a));
  return {
    r: top.r * alpha + backdrop.r * (1 - alpha),
    g: top.g * alpha + backdrop.g * (1 - alpha),
    b: top.b * alpha + backdrop.b * (1 - alpha),
    a: 1,
  };
}

export function relativeLuminance(color: Rgba): number {
  const toLinear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(color.r) + 0.7152 * toLinear(color.g) + 0.0722 * toLinear(color.b);
}

export function contrastRatio(foreground: Rgba, background: Rgba): number {
  const fg = composite(foreground, background);
  const lighter = Math.max(relativeLuminance(fg), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(fg), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function contrastRatioOf(foreground: string, background: string): number {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  if (!fg || !bg) {
    throw new Error(`Unable to parse colors: ${foreground} / ${background}`);
  }
  return contrastRatio(fg, composite(bg, WHITE));
}

/** WCAG large text: at least 18pt (24 CSS px), or 14pt (18.66 CSS px) bold. */
export function isLargeText(fontSize: number, fontWeight: number): boolean {
  return fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
}

/** A background layer found while walking from an element to the root. */
export type BackgroundLayer = { kind: 'color'; color: string } | { kind: 'gradient'; stops: string[] };

export interface TextPaint {
  found: boolean;
  foreground: string;
  /** Layers from the element outward; the walk stops at the first opaque color. */
  layers: BackgroundLayer[];
  fontSize: number;
  fontWeight: number;
  text: string;
}

/**
 * Collects the text color and every background layer behind an element. Gradient
 * layers keep all of their color stops so the worst stop can be measured, which is
 * what axe declines to do for gradients and reports as incomplete.
 */
export async function measureTextPaint(page: Page, selector: string, pseudoElement?: string): Promise<TextPaint> {
  return await page.evaluate(
    ({ selector: targetSelector, pseudoElement: pseudo }) => {
      const node = document.querySelector(targetSelector);
      if (!node) {
        return { found: false, foreground: '', layers: [], fontSize: 0, fontWeight: 400, text: '' };
      }
      const style = window.getComputedStyle(node, pseudo ?? null);
      const layers: Array<{ kind: 'color'; color: string } | { kind: 'gradient'; stops: string[] }> = [];
      const isTransparent = (color: string) => /rgba\([^)]*,\s*0\)$/.test(color) || color === 'transparent';
      const isOpaque = (color: string) => /^rgb\(/.test(color) || /rgba\([^)]*,\s*1\)$/.test(color);
      for (let current: Element | null = node; current; current = current.parentElement) {
        const computed = window.getComputedStyle(current);
        if (/gradient\(/.test(computed.backgroundImage)) {
          layers.push({ kind: 'gradient', stops: computed.backgroundImage.match(/rgba?\([^)]*\)/g) ?? [] });
        }
        if (!isTransparent(computed.backgroundColor)) {
          layers.push({ kind: 'color', color: computed.backgroundColor });
          if (isOpaque(computed.backgroundColor)) {
            break;
          }
        }
      }
      return {
        found: true,
        foreground: style.color,
        layers,
        fontSize: Number.parseFloat(style.fontSize),
        fontWeight: Number.parseInt(style.fontWeight || '400', 10),
        text: (node.textContent ?? '').trim().slice(0, 60),
      };
    },
    { selector, pseudoElement },
  );
}

/** Every opaque backdrop the text can sit on, composited from the outermost layer inward. */
export function candidateBackgrounds(layers: BackgroundLayer[]): Rgba[] {
  let backdrops: Rgba[] = [WHITE];
  for (const layer of [...layers].reverse()) {
    if (layer.kind === 'color') {
      const color = parseColor(layer.color);
      if (color) {
        backdrops = backdrops.map((backdrop) => composite(color, backdrop));
      }
    } else {
      const stops = layer.stops.map(parseColor).filter((stop): stop is Rgba => stop !== null);
      if (stops.length > 0) {
        backdrops = backdrops.flatMap((backdrop) => stops.map((stop) => composite(stop, backdrop)));
      }
    }
  }
  return backdrops;
}

/** The lowest contrast between the text color and any backdrop it can sit on. */
export function worstContrast(paint: TextPaint): number {
  const foreground = parseColor(paint.foreground);
  if (!foreground) {
    throw new Error(`Unable to parse text color: ${paint.foreground}`);
  }
  return Math.min(...candidateBackgrounds(paint.layers).map((backdrop) => contrastRatio(foreground, backdrop)));
}

/** SC 1.4.3 minimum for the measured text. */
export function minimumContrastFor(paint: TextPaint): number {
  return isLargeText(paint.fontSize, paint.fontWeight) ? 3 : 4.5;
}
