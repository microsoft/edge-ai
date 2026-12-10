import React, { type ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';

import Mermaid, { applyAccessibility, commentAccessibility, diagramType } from '../index';

expect.extend(toHaveNoViolations);

let mockColorMode: 'light' | 'dark' = 'light';
const mockInitialize = jest.fn();
const mockRender = jest.fn();
const mockThemeConfig = {
  mermaid: {
    options: { securityLevel: 'strict' },
    theme: { light: 'neutral', dark: 'dark' },
  },
};

jest.mock(
  '@docusaurus/ErrorBoundary',
  () => {
    const ReactModule = jest.requireActual<typeof import('react')>('react');

    return {
      __esModule: true,
      default: class MockErrorBoundary extends ReactModule.Component<
        { children: ReactNode; fallback: (params: { error: Error; tryAgain: () => void }) => ReactNode },
        { error: Error | null; retryKey: number }
      > {
        state = { error: null, retryKey: 0 };

        static getDerivedStateFromError(error: Error) {
          return { error };
        }

        private tryAgain = () => {
          this.setState(({ retryKey }) => ({ error: null, retryKey: retryKey + 1 }));
        };

        render() {
          if (this.state.error) {
            return this.props.fallback({ error: this.state.error, tryAgain: this.tryAgain });
          }

          return ReactModule.createElement(
            ReactModule.Fragment,
            { key: this.state.retryKey },
            this.props.children,
          );
        }
      },
    };
  },
  { virtual: true },
);

jest.mock(
  '@docusaurus/theme-common',
  () => ({
    ErrorBoundaryErrorMessageFallback: ({ error, tryAgain }: { error: Error; tryAgain: () => void }) => (
      <div>
        <p>{error.message}</p>
        <button type="button" onClick={tryAgain}>
          Try again
        </button>
      </div>
    ),
    useColorMode: () => ({ colorMode: mockColorMode }),
    useThemeConfig: () => mockThemeConfig,
  }),
  { virtual: true },
);

jest.mock('@docusaurus/theme-mermaid/client', () => ({ MermaidContainerClassName: 'theme-mermaid' }), {
  virtual: true,
});

jest.mock(
  'mermaid',
  () => ({
    __esModule: true,
    default: {
      initialize: (...args: unknown[]) => mockInitialize(...args),
      render: (...args: unknown[]) => mockRender(...args),
    },
  }),
  { virtual: true },
);

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function renderResult(name: string, bindFunctions = jest.fn()) {
  return {
    bindFunctions,
    diagramType: 'flowchart-v2',
    svg: `<svg role="graphics-document document" aria-roledescription="flowchart-v2" aria-label="${name}" data-render="${name}"><g><text>${name}</text></g></svg>`,
  };
}

beforeEach(() => {
  mockColorMode = 'light';
  mockInitialize.mockClear();
  mockRender.mockReset();
});

describe('diagramType', () => {
  it.each([
    ['flowchart LR\n  A --> B', 'flowchart'],
    ['%% comment\n\n  sequenceDiagram\n  A->>B: hi', 'sequenceDiagram'],
    ['---\ntitle: Example\n---\nsankey-beta\na,b,1', 'sankey-beta'],
    ['---\ntitle: Unterminated', ''],
    ['%% only a comment', ''],
    ['', ''],
  ])('%p -> %p', (source, expected) => {
    expect(diagramType(source)).toBe(expected);
  });
});

describe('commentAccessibility', () => {
  it('reads %% accTitle and %% accDescr comments for sankey diagrams', () => {
    const source = 'sankey-beta\n%% accTitle: Energy flow \n%%accDescr:Flow from sources to sinks\nA,B,10';
    expect(commentAccessibility(source)).toEqual({
      title: 'Energy flow',
      description: 'Flow from sources to sinks',
    });
  });

  it('supports the plain sankey keyword and CRLF line endings', () => {
    const source = '---\r\nconfig: {}\r\n---\r\nsankey\r\n%% accTitle: T\r\n%% accDescr: D\r\nA,B,1';
    expect(commentAccessibility(source)).toEqual({ title: 'T', description: 'D' });
  });

  it('returns null when either piece of metadata is missing', () => {
    expect(commentAccessibility('sankey-beta\n%% accTitle: Only title\nA,B,1')).toBeNull();
    expect(commentAccessibility('sankey-beta\n%% accDescr: Only description\nA,B,1')).toBeNull();
  });

  it('returns null for diagram types with native accessibility syntax', () => {
    expect(commentAccessibility('flowchart LR\n%% accTitle: T\n%% accDescr: D\nA --> B')).toBeNull();
  });
});

describe('applyAccessibility', () => {
  const metadata = { title: 'Flow <A> & "B"', description: 'Sources > sinks' };

  it('adds an escaped title and description referenced from the svg element', () => {
    const svg = '<svg id="m1" viewBox="0 0 10 10"><g></g></svg>';
    const result = applyAccessibility(svg, 'm1', metadata);
    expect(result).toBe(
      '<svg id="m1" viewBox="0 0 10 10" aria-labelledby="chart-title-m1" aria-describedby="chart-desc-m1">' +
        '<title id="chart-title-m1">Flow &lt;A&gt; &amp; &quot;B&quot;</title>' +
        '<desc id="chart-desc-m1">Sources &gt; sinks</desc><g></g></svg>',
    );

    const host = document.createElement('div');
    host.innerHTML = result;
    const svgElement = host.querySelector('svg') as SVGElement;
    expect(host.querySelector(`#${svgElement.getAttribute('aria-labelledby')}`)?.textContent).toBe(
      'Flow <A> & "B"',
    );
  });

  it('leaves an svg that already has aria-labelledby unchanged', () => {
    const svg = '<svg aria-labelledby="existing"><title id="existing">T</title></svg>';
    expect(applyAccessibility(svg, 'm1', metadata)).toBe(svg);
  });

  it('leaves markup without an svg element unchanged', () => {
    expect(applyAccessibility('<div>no diagram</div>', 'm1', metadata)).toBe('<div>no diagram</div>');
  });
});

describe('Mermaid', () => {
  it('renders the SVG from the mocked mermaid module with the active theme config', async () => {
    const bind = jest.fn();
    mockRender.mockResolvedValueOnce(renderResult('light', bind));

    const view = render(<Mermaid value="flowchart LR; A --> B" />);

    await waitFor(() => expect(view.container.querySelector('[data-render="light"]')).toBeInTheDocument());
    expect(mockInitialize).toHaveBeenCalledWith({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'neutral',
    });
    expect(mockRender).toHaveBeenCalledWith(expect.stringMatching(/^mermaid-svg-\d+-1$/), 'flowchart LR; A --> B');
    const container = view.container.querySelector('.theme-mermaid');
    expect(container).toHaveClass('container');
    await waitFor(() => expect(bind).toHaveBeenCalledWith(container));
  });

  it('adds title and description from comment metadata for sankey diagrams', async () => {
    mockRender.mockResolvedValueOnce({ svg: '<svg role="graphics-document document"><g></g></svg>' });
    const source = 'sankey-beta\n%% accTitle: Energy flow\n%% accDescr: Flow from sources to sinks\nA,B,10';

    const view = render(<Mermaid value={source} />);

    const svg = await waitFor(() => {
      const element = view.container.querySelector('svg');
      expect(element).toHaveAttribute('aria-labelledby');
      return element as SVGElement;
    });
    expect(svg.querySelector('title')).toHaveTextContent('Energy flow');
    expect(svg.querySelector('desc')).toHaveTextContent('Flow from sources to sinks');
    expect(svg.getAttribute('aria-describedby')).toBe(svg.querySelector('desc')?.id);
  });

  it('serializes renders so mermaid.initialize is not interleaved', async () => {
    const first = deferred<ReturnType<typeof renderResult>>();
    mockRender.mockReturnValueOnce(first.promise).mockResolvedValueOnce(renderResult('second'));

    const view = render(
      <>
        <Mermaid value="flowchart LR; A --> B" />
        <Mermaid value="flowchart LR; C --> D" />
      </>,
    );

    await waitFor(() => expect(mockRender).toHaveBeenCalledTimes(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockInitialize).toHaveBeenCalledTimes(1);
    expect(mockRender).toHaveBeenCalledTimes(1);

    await act(async () => first.resolve(renderResult('first')));

    await waitFor(() => expect(view.container.querySelector('[data-render="second"]')).toBeInTheDocument());
    expect(view.container.querySelector('[data-render="first"]')).toBeInTheDocument();
    expect(mockInitialize).toHaveBeenCalledTimes(2);
  });

  it('raises the dark theme edge-label background for label contrast', async () => {
    mockColorMode = 'dark';
    mockRender.mockResolvedValueOnce(renderResult('dark', jest.fn()));

    const view = render(<Mermaid value="flowchart LR; A -- label --> B" />);

    await waitFor(() => expect(view.container.querySelector('[data-render="dark"]')).toBeInTheDocument());
    expect(mockInitialize).toHaveBeenCalledWith({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'dark',
      themeVariables: { edgeLabelBackground: '#4a4a4a' },
    });
  });

  it('retains the settled SVG until the active theme replacement succeeds', async () => {
    const firstBind = jest.fn();
    const secondBind = jest.fn();
    const replacement = deferred<ReturnType<typeof renderResult>>();
    mockRender
      .mockResolvedValueOnce(renderResult('light', firstBind))
      .mockReturnValueOnce(replacement.promise);

    const view = render(<Mermaid value="flowchart LR; A --> B" />);
    expect(view.container.querySelector('svg')).toBeNull();
    await waitFor(() => expect(view.container.querySelector('[data-render="light"]')).toBeInTheDocument());
    await waitFor(() => expect(firstBind).toHaveBeenCalledWith(view.container.querySelector('.theme-mermaid')));

    mockColorMode = 'dark';
    view.rerender(<Mermaid value="flowchart LR; A --> B" />);
    await waitFor(() => expect(mockRender).toHaveBeenCalledTimes(2));
    expect(mockInitialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }));

    const retainedSettledSvg = view.container.querySelector('[data-render="light"]') !== null;
    const pendingSvgCount = view.container.querySelectorAll('svg').length;

    await act(async () => replacement.resolve(renderResult('dark', secondBind)));
    await waitFor(() => expect(view.container.querySelector('[data-render="dark"]')).toBeInTheDocument());
    expect(view.container.querySelector('[data-render="light"]')).toBeNull();
    expect(retainedSettledSvg).toBe(true);
    expect(pendingSvgCount).toBe(1);
    await waitFor(() => expect(secondBind).toHaveBeenCalledWith(view.container.querySelector('.theme-mermaid')));
  });

  it('removes mermaid’s temporary element when a render fails', async () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const leftover = document.createElement('div');
    leftover.id = 'dmermaid-svg-5000000-1';
    document.body.appendChild(leftover);
    mockRender.mockRejectedValueOnce(new Error('parse error'));

    try {
      render(<Mermaid value="flowchart LR; A -->" />);
      expect(await screen.findByRole('alert')).toHaveTextContent('parse error');
      expect(mockRender).toHaveBeenCalledWith('mermaid-svg-5000000-1', 'flowchart LR; A -->');
      expect(document.getElementById('dmermaid-svg-5000000-1')).toBeNull();
    } finally {
      randomSpy.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('recovers through the error boundary after an initial rejection and focuses the diagram', async () => {
    const recovered = renderResult('recovered');
    mockRender.mockRejectedValueOnce(new Error('render failed')).mockResolvedValueOnce(recovered);
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const focusGraphic = jest.spyOn(SVGElement.prototype, 'focus');

    try {
      const view = render(<Mermaid value="flowchart LR; A --> B" />);
      expect(await screen.findByText('render failed')).toBeInTheDocument();
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('render failed');
      expect(alert).toHaveAttribute('aria-atomic', 'true');
      expect(screen.getByRole('button', { name: 'Try again' })).not.toHaveFocus();

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

      await waitFor(() => {
        const graphic = view.container.querySelector('[data-render="recovered"]');
        expect(graphic).toBeInTheDocument();
        expect(graphic).toHaveAttribute('tabindex', '-1');
        expect(focusGraphic).toHaveBeenCalledTimes(1);
      });
      expect(mockRender).toHaveBeenCalledTimes(2);
    } finally {
      focusGraphic.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('focuses the retry button when the retry also rejects', async () => {
    mockRender
      .mockRejectedValueOnce(new Error('initial render failed'))
      .mockRejectedValueOnce(new Error('retry render failed'));
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      render(<Mermaid value="flowchart LR; A --> B" />);
      expect(await screen.findByText('initial render failed')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent('retry render failed');
        expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
      });
      expect(mockRender).toHaveBeenCalledTimes(2);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('suppresses stale completions after a value change', async () => {
    const stale = deferred<ReturnType<typeof renderResult>>();
    const current = deferred<ReturnType<typeof renderResult>>();
    mockRender.mockReturnValueOnce(stale.promise).mockReturnValueOnce(current.promise);

    const view = render(<Mermaid value="flowchart LR; A --> B" />);
    await waitFor(() => expect(mockRender).toHaveBeenCalledTimes(1));
    view.rerender(<Mermaid value="flowchart LR; A --> C" />);

    await act(async () => stale.resolve(renderResult('stale')));
    await waitFor(() => expect(mockRender).toHaveBeenCalledTimes(2));
    expect(view.container.querySelector('svg')).toBeNull();

    await act(async () => current.resolve(renderResult('current')));
    await waitFor(() => expect(view.container.querySelector('[data-render="current"]')).toBeInTheDocument());
    expect(view.container.querySelector('[data-render="stale"]')).toBeNull();
  });

  it('suppresses a stale rejection after a value change', async () => {
    const stale = deferred<ReturnType<typeof renderResult>>();
    mockRender.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(renderResult('current'));

    const view = render(<Mermaid value="flowchart LR; A --> B" />);
    await waitFor(() => expect(mockRender).toHaveBeenCalledTimes(1));
    view.rerender(<Mermaid value="flowchart LR; A --> C" />);

    await act(async () => stale.reject(new Error('stale failure')));
    await waitFor(() => expect(view.container.querySelector('[data-render="current"]')).toBeInTheDocument());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('suppresses a completion after unmount', async () => {
    const pending = deferred<ReturnType<typeof renderResult>>();
    mockRender.mockReturnValueOnce(pending.promise);
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const view = render(<Mermaid value="flowchart LR; A --> B" />);
      await waitFor(() => expect(mockRender).toHaveBeenCalledTimes(1));
      view.unmount();

      await act(async () => pending.resolve(renderResult('unmounted')));
      expect(view.container.querySelector('svg')).toBeNull();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it('has no accessibility violations for a rendered diagram', async () => {
    mockRender.mockResolvedValueOnce(renderResult('Deployment flow'));
    const view = render(<Mermaid value="flowchart LR; A --> B" />);
    await waitFor(() => expect(view.container.querySelector('svg')).toBeInTheDocument());

    expect(await axe(view.container.querySelector('.theme-mermaid') as HTMLElement)).toHaveNoViolations();
  });

  it('has no accessibility violations for a sankey diagram with comment metadata', async () => {
    mockRender.mockResolvedValueOnce({ svg: '<svg role="graphics-document document"><g></g></svg>' });
    const view = render(<Mermaid value={'sankey-beta\n%% accTitle: Flow\n%% accDescr: Sources to sinks\nA,B,1'} />);
    await waitFor(() => expect(view.container.querySelector('svg[aria-labelledby]')).toBeInTheDocument());

    expect(await axe(view.container)).toHaveNoViolations();
  });

  it('has no accessibility violations in the error state', async () => {
    mockRender.mockRejectedValueOnce(new Error('render failed'));
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const view = render(<Mermaid value="flowchart LR; A --> B" />);
      await screen.findByRole('alert');
      expect(await axe(view.container)).toHaveNoViolations();
    } finally {
      consoleError.mockRestore();
    }
  });
});
