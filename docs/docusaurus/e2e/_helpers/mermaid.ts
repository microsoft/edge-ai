import { readMermaidInventory } from './mermaidInventory';

export interface MermaidFence {
  file: string;
  startLine: number;
  source: string;
  title: string;
  description: string;
}

export interface MermaidRouteCase {
  name: string;
  path: string;
  diagramCount: number;
}

const inventory = readMermaidInventory();

/** Every deployed Mermaid fence with its authored accTitle and accDescr, in source order. */
export const MERMAID_FENCES: readonly MermaidFence[] = inventory.fences as MermaidFence[];

/** Deployed routes that render Mermaid, with the number of diagrams each must render. */
export const MERMAID_ROUTES: readonly MermaidRouteCase[] = inventory.routes as MermaidRouteCase[];

export function fencesForRoute(routeCase: MermaidRouteCase): MermaidFence[] {
  return MERMAID_FENCES.filter((fence) => fence.file === routeCase.name).sort((a, b) => a.startLine - b.startLine);
}

/** Mermaid's first non-comment, non-frontmatter keyword, e.g. "flowchart" or "sankey-beta". */
export function diagramFamily(source: string): string {
  const lines = source.split(/\r?\n/);
  let index = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, lineIndex) => lineIndex > 0 && line.trim() === '---');
    index = end < 0 ? lines.length : end + 1;
  }
  const declaration = lines.slice(index).map((line) => line.trim()).find((line) => line && !line.startsWith('%%')) ?? '';
  return declaration.split(/\s+/, 1)[0];
}

export const normalizeWhitespace = (value: string): string => value.replace(/\s+/g, ' ').trim();

/** Rendered diagrams are the SVG roots Docusaurus' Mermaid component injects. */
export const MERMAID_SVG = '.docusaurus-mermaid-container > svg';
