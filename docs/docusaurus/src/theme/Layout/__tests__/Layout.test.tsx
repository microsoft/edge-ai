import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import LayoutWrapper, { isSearchRoute, resetInitialLoadForTests } from '../index';

expect.extend(toHaveNoViolations);

const mockLocation = { pathname: '/', hash: '' };
let mockRenderFallback = true;

jest.mock('@docusaurus/router', () => ({ useLocation: () => mockLocation }), { virtual: true });

jest.mock(
  '@theme-original/Layout',
  () => ({
    __esModule: true,
    default: ({ children }: { children?: React.ReactNode }) =>
      mockRenderFallback ? (
        <>
          <a href="#__docusaurus_skipToContent_fallback">Skip to main content</a>
          <div id="__docusaurus_skipToContent_fallback">{children}</div>
        </>
      ) : (
        <div>{children}</div>
      ),
  }),
  { virtual: true },
);

type LayoutProps = React.ComponentProps<typeof LayoutWrapper>;

function setLocation(pathname: string, hash = ''): void {
  mockLocation.pathname = pathname;
  mockLocation.hash = hash;
}

const fallback = (): HTMLElement => document.getElementById('__docusaurus_skipToContent_fallback') as HTMLElement;

function renderLayout(children: React.ReactNode) {
  const props = { children } as LayoutProps;
  const view = render(<LayoutWrapper {...props} />);
  return {
    ...view,
    rerenderWith: (nextChildren: React.ReactNode) =>
      view.rerender(<LayoutWrapper {...({ children: nextChildren } as LayoutProps)} />),
  };
}

let rafSpy: jest.SpyInstance;

beforeEach(() => {
  resetInitialLoadForTests();
  setLocation('/docs/intro');
  mockRenderFallback = true;
  rafSpy = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
});

afterEach(() => {
  rafSpy.mockRestore();
});

describe('isSearchRoute', () => {
  it.each([
    ['/search', true],
    ['/search/', true],
    ['search', true],
    ['/edge-ai/search', true],
    ['/docs/search-tips', false],
    ['/research', false],
    ['/', false],
  ])('%p -> %p', (pathname, expected) => {
    expect(isSearchRoute(pathname)).toBe(expected);
  });
});

describe('LayoutWrapper focus management', () => {
  const content = (
    <main>
      <h1>Page</h1>
    </main>
  );

  it('does not move focus on the initial page load', () => {
    renderLayout(content);
    expect(screen.getByRole('main')).not.toHaveFocus();
    expect(screen.getByRole('main')).not.toHaveAttribute('tabindex');
  });

  it('moves focus to the main landmark after a client-side route change', () => {
    const view = renderLayout(content);

    setLocation('/docs/next');
    view.rerenderWith(content);

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(main).toHaveFocus();
    expect(rafSpy).toHaveBeenCalled();
  });

  it('does not move focus on in-page hash navigation', () => {
    const view = renderLayout(content);

    setLocation('/docs/intro', '#section');
    view.rerenderWith(content);

    expect(screen.getByRole('main')).not.toHaveFocus();
  });

  it('keeps the initial-load guard across remounts until reset', () => {
    const first = renderLayout(content);
    first.unmount();

    setLocation('/docs/other');
    renderLayout(content);

    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('keeps an existing tabindex of -1 on the main landmark', () => {
    const view = renderLayout(
      <main tabIndex={-1}>
        <h1>Page</h1>
      </main>,
    );
    const setAttribute = jest.spyOn(screen.getByRole('main'), 'setAttribute');

    setLocation('/docs/next');
    view.rerenderWith(
      <main tabIndex={-1}>
        <h1>Page</h1>
      </main>,
    );

    expect(setAttribute).not.toHaveBeenCalledWith('tabindex', '-1');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('focuses the promoted fallback on the search route', () => {
    const view = renderLayout(<h1>Search</h1>);

    setLocation('/search');
    view.rerenderWith(<h1>Search</h1>);

    expect(fallback()).toHaveAttribute('role', 'main');
    expect(fallback()).toHaveFocus();
  });
});

describe('LayoutWrapper search route landmark', () => {
  it('promotes the skip-link target to role=main on the search route when no main exists', () => {
    setLocation('/search');
    renderLayout(<h1>Search the documentation</h1>);

    expect(screen.getByRole('main')).toBe(fallback());
  });

  it('does not promote the skip-link target when a main element exists', () => {
    setLocation('/search');
    renderLayout(
      <main>
        <h1>Search</h1>
      </main>,
    );

    expect(fallback()).not.toHaveAttribute('role');
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('does not promote the skip-link target on other routes', () => {
    renderLayout(<h1>Intro</h1>);
    expect(fallback()).not.toHaveAttribute('role');
  });

  it('removes the role when leaving the search route', () => {
    setLocation('/search');
    const view = renderLayout(<h1>Search</h1>);
    expect(fallback()).toHaveAttribute('role', 'main');

    setLocation('/docs/intro');
    view.rerenderWith(<h1>Intro</h1>);

    expect(fallback()).not.toHaveAttribute('role');
  });

  it('removes a stale role=main on non-search routes', () => {
    const view = renderLayout(<h1>Intro</h1>);
    fallback().setAttribute('role', 'main');

    setLocation('/docs/other');
    view.rerenderWith(<h1>Other</h1>);

    expect(fallback()).not.toHaveAttribute('role');
  });

  it('removes the role when unmounted', () => {
    setLocation('/search');
    const view = renderLayout(<h1>Search</h1>);
    const node = fallback();

    view.unmount();

    expect(node).not.toHaveAttribute('role');
  });

  it('does nothing when the layout has no skip-link target', () => {
    mockRenderFallback = false;
    setLocation('/search');

    renderLayout(<h1>Bare</h1>);

    expect(document.querySelector('[role="main"]')).toBeNull();
  });

  it('has no accessibility violations on the search route', async () => {
    setLocation('/search');
    const { container } = renderLayout(<h1>Search the documentation</h1>);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no accessibility violations on a docs route after navigation', async () => {
    const page = (
      <main>
        <h1>Page</h1>
      </main>
    );
    const view = renderLayout(page);
    setLocation('/docs/next');
    view.rerenderWith(page);
    expect(await axe(view.container)).toHaveNoViolations();
  });
});
