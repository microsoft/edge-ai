import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ErrorBoundary from '@docusaurus/ErrorBoundary';
import { ErrorBoundaryErrorMessageFallback, useColorMode, useThemeConfig } from '@docusaurus/theme-common';
import { MermaidContainerClassName } from '@docusaurus/theme-mermaid/client';
import type { ThemeConfig } from '@docusaurus/theme-mermaid';
import type { Props } from '@theme/Mermaid';
import type { MermaidConfig, RenderResult } from 'mermaid';

import styles from './styles.module.css';

// Renders run one at a time: mermaid.initialize is global, so concurrent renders
// with different color-mode configs would race.
let renderQueue: Promise<void> = Promise.resolve();
let mermaidPromise: Promise<typeof import('mermaid')['default']> | undefined;

function loadMermaid(): Promise<typeof import('mermaid')['default']> {
  mermaidPromise ??= import('mermaid').then((module) => module.default);
  return mermaidPromise;
}

function enqueueRender(id: string, text: string, config: MermaidConfig): Promise<RenderResult> {
  const render = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize(config);

    try {
      return await mermaid.render(id, text);
    } catch (error) {
      document.querySelector(`#d${id}`)?.remove();
      throw error;
    }
  });

  renderQueue = render.then(() => undefined, () => undefined);
  return render;
}

// Diagram types whose grammar has no accTitle/accDescr; their metadata is authored as
// `%% accTitle:` and `%% accDescr:` comments (see scripts/validate-mermaid-accessibility.mjs).
const COMMENT_METADATA_DIAGRAM_TYPES = new Set(['sankey', 'sankey-beta']);

export interface DiagramAccessibility {
  title: string;
  description: string;
}

export function diagramType(source: string): string {
  const lines = source.split(/\r?\n/);
  let index = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, lineIndex) => lineIndex > 0 && line.trim() === '---');
    index = end < 0 ? lines.length : end + 1;
  }
  for (; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line && !line.startsWith('%%')) {
      return line.split(/\s+/)[0];
    }
  }
  return '';
}

export function commentAccessibility(source: string): DiagramAccessibility | null {
  if (!COMMENT_METADATA_DIAGRAM_TYPES.has(diagramType(source))) {
    return null;
  }
  const find = (name: string): string | undefined =>
    source.match(new RegExp(`^\\s*%%\\s*${name}\\s*:\\s*(.+)$`, 'm'))?.[1].trim();
  const title = find('accTitle');
  const description = find('accDescr');
  return title && description ? { title, description } : null;
}

const escapeXml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Adds an SVG title and description, referenced by aria-labelledby and aria-describedby, as Mermaid does for types with native support. */
export function applyAccessibility(svg: string, id: string, metadata: DiagramAccessibility): string {
  const opening = svg.match(/<svg\b[^>]*>/);
  if (!opening || /aria-labelledby=/.test(opening[0])) {
    return svg;
  }
  const titleId = `chart-title-${id}`;
  const descId = `chart-desc-${id}`;
  const tag = opening[0].replace(/>$/, ` aria-labelledby="${titleId}" aria-describedby="${descId}">`);
  const children = `<title id="${titleId}">${escapeXml(metadata.title)}</title><desc id="${descId}">${escapeXml(metadata.description)}</desc>`;
  return svg.replace(opening[0], tag + children);
}

// SC 1.4.3: Mermaid's dark theme derives an edge-label background of #585858, which
// leaves its #ccc label text at 4.43:1; #4a4a4a raises that pair to 5.5:1.
export const DARK_THEME_VARIABLES = { edgeLabelBackground: '#4a4a4a' } as const;

function MermaidRenderer({ value, retryPending }: Props & { retryPending: { current: boolean } }): ReactNode {
  const [id] = useState(() => `mermaid-svg-${Math.round(Math.random() * 10000000)}`);
  const [result, setResult] = useState<RenderResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const renderGeneration = useRef(0);
  const { colorMode } = useColorMode();
  const mermaidConfig = (useThemeConfig() as unknown as ThemeConfig).mermaid;
  const config = useMemo<MermaidConfig>(() => {
    const base: MermaidConfig = { startOnLoad: false, ...mermaidConfig.options, theme: mermaidConfig.theme[colorMode] };
    return colorMode === 'dark'
      ? { ...base, themeVariables: { ...mermaidConfig.options?.themeVariables, ...DARK_THEME_VARIABLES } }
      : base;
  }, [colorMode, mermaidConfig.options, mermaidConfig.theme]);

  useEffect(() => {
    let active = true;
    setError(null);

    renderGeneration.current += 1;
    enqueueRender(id + '-' + renderGeneration.current, value, config).then(
      (renderResult) => {
        if (active) {
          const metadata = commentAccessibility(value);
          setResult(metadata ? { ...renderResult, svg: applyAccessibility(renderResult.svg, id, metadata) } : renderResult);
        }
      },
      (renderError: unknown) => {
        if (active) {
          setError(renderError);
        }
      },
    );

    return () => {
      active = false;
    };
  }, [config, id, value]);

  if (error) {
    throw error;
  }
  if (!result) {
    return null;
  }

  return <MermaidRenderResult result={result} retryPending={retryPending} />;
}

function MermaidRenderResult({
  result,
  retryPending,
}: {
  result: RenderResult;
  retryPending: { current: boolean };
}): ReactNode {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    result.bindFunctions?.(containerRef.current!);
    if (retryPending.current) {
      retryPending.current = false;
      const graphic = containerRef.current?.querySelector<SVGElement>('svg[role~="graphics-document"]');
      graphic?.setAttribute('tabindex', '-1');
      graphic?.focus();
    }
  }, [result, retryPending]);

  return (
    <div
      ref={containerRef}
      className={`${MermaidContainerClassName} ${styles.container}`}
      dangerouslySetInnerHTML={{ __html: result.svg }}
    />
  );
}

function MermaidErrorFallback({
  error,
  tryAgain,
  retryPending,
}: {
  error: Error;
  tryAgain: () => void;
  retryPending: { current: boolean };
}): ReactNode {
  const containerRef = useRef<HTMLDivElement>(null);
  const shouldFocusRetry = retryPending.current;

  useEffect(() => {
    if (shouldFocusRetry) {
      retryPending.current = false;
      containerRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }
  }, [retryPending, shouldFocusRetry]);

  return (
    <div ref={containerRef} role="alert" aria-atomic="true">
      <ErrorBoundaryErrorMessageFallback
        error={error}
        tryAgain={() => {
          retryPending.current = true;
          tryAgain();
        }}
      />
    </div>
  );
}

/** Mermaid diagram with serialized rendering and a recoverable error state that restores focus on retry. */
export default function Mermaid(props: Props): ReactNode {
  const retryPending = useRef(false);

  return (
    <ErrorBoundary fallback={(params) => (
      <MermaidErrorFallback {...params} retryPending={retryPending} />
    )}>
      <MermaidRenderer {...props} retryPending={retryPending} />
    </ErrorBoundary>
  );
}

