import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import type {
  PropSidebarBreadcrumbsItem,
  PropSidebarItemCategory,
  PropSidebarItemLink,
} from '@docusaurus/plugin-content-docs';
import DocBreadcrumbsWrapper, { landingHref } from '../index';

expect.extend(toHaveNoViolations);

let mockBreadcrumbs: PropSidebarBreadcrumbsItem[] | null = null;
let mockHomePageRoute: { path: string } | undefined;
const mockStructuredData = jest.fn();

jest.mock(
  '@docusaurus/theme-common',
  () => ({ ThemeClassNames: { docs: { docBreadcrumbs: 'theme-doc-breadcrumbs' } } }),
  { virtual: true },
);
jest.mock(
  '@docusaurus/plugin-content-docs/client',
  () => ({ useSidebarBreadcrumbs: () => mockBreadcrumbs }),
  { virtual: true },
);
jest.mock(
  '@docusaurus/theme-common/internal',
  () => ({ useHomePageRoute: () => mockHomePageRoute }),
  { virtual: true },
);
jest.mock(
  '@docusaurus/Translate',
  () => ({ translate: ({ message }: { message: string }) => message }),
  { virtual: true },
);
jest.mock(
  '@theme-original/DocBreadcrumbs/Items/Home',
  () => ({
    __esModule: true,
    default: () => (
      <li className="breadcrumbs__item">
        <a href="/" aria-label="Home page" className="breadcrumbs__link">
          Home
        </a>
      </li>
    ),
  }),
  { virtual: true },
);
jest.mock(
  '@theme-original/DocBreadcrumbs/StructuredData',
  () => ({
    __esModule: true,
    default: (props: unknown) => {
      mockStructuredData(props);
      return null;
    },
  }),
  { virtual: true },
);

function link(overrides: Partial<PropSidebarItemLink> = {}): PropSidebarItemLink {
  return { type: 'link', label: 'Page', href: '/docs/page', docId: 'page', unlisted: false, ...overrides };
}

function category(overrides: Partial<PropSidebarItemCategory> = {}): PropSidebarItemCategory {
  return {
    type: 'category',
    label: 'Category',
    items: [],
    collapsed: true,
    collapsible: true,
    ...overrides,
  };
}

beforeEach(() => {
  mockBreadcrumbs = null;
  mockHomePageRoute = undefined;
  mockStructuredData.mockClear();
});

describe('landingHref', () => {
  it('returns the item href', () => {
    expect(landingHref(category({ href: '/getting-started' }))).toBe('/getting-started');
    expect(landingHref(link({ href: '/docs/page' }))).toBe('/docs/page');
  });

  it('returns undefined for categories whose landing link is unlisted', () => {
    expect(landingHref(category({ href: '/hidden', linkUnlisted: true }))).toBeUndefined();
  });

  it('falls back to a README first child', () => {
    const item = category({
      items: [link({ href: '/observability/README', docId: 'observability/README' }), link()],
    });
    expect(landingHref(item)).toBe('/observability/README');
  });

  it.each([
    ['an unlisted README', link({ href: '/x/README', docId: 'x/README', unlisted: true })],
    ['a non-README doc', link({ href: '/x/intro', docId: 'x/intro' })],
    ['a link without a docId', link({ href: '/x/README', docId: undefined })],
    ['a nested category', category({ label: 'Nested', href: '/x/README' })],
  ])('returns undefined when the first child is %s', (_name, first) => {
    expect(landingHref(category({ items: [first] }))).toBeUndefined();
  });

  it('returns undefined for an empty category without an href', () => {
    expect(landingHref(category())).toBeUndefined();
  });
});

describe('DocBreadcrumbsWrapper', () => {
  const trail = (): PropSidebarBreadcrumbsItem[] => [
    category({ label: 'Getting Started', href: '/getting-started' }),
    category({ label: 'Deep Dive', items: [link({ docId: 'other' })] }),
    link({ label: 'Install', href: '/getting-started/install' }),
  ];

  it('renders nothing without breadcrumbs', () => {
    const { container } = render(<DocBreadcrumbsWrapper />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a navigation named Breadcrumbs with structured data', () => {
    mockBreadcrumbs = trail();
    render(<DocBreadcrumbsWrapper />);
    const nav = screen.getByRole('navigation', { name: 'Breadcrumbs' });
    expect(nav).toHaveClass('theme-doc-breadcrumbs', 'breadcrumbsContainer');
    expect(mockStructuredData).toHaveBeenCalledWith({ breadcrumbs: mockBreadcrumbs });
  });

  it('marks only the last crumb as the current page', () => {
    mockBreadcrumbs = trail();
    render(<DocBreadcrumbsWrapper />);
    const nav = screen.getByRole('navigation', { name: 'Breadcrumbs' });
    const current = within(nav).getByText('Install');
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current.tagName).toBe('SPAN');
    expect(nav.querySelectorAll('[aria-current]')).toHaveLength(1);
    const items = within(nav).getAllByRole('listitem');
    expect(items[items.length - 1]).toHaveClass('breadcrumbs__item--active');
  });

  it('links crumbs with a landing page and renders the rest as text', () => {
    mockBreadcrumbs = trail();
    render(<DocBreadcrumbsWrapper />);
    expect(screen.getByRole('link', { name: 'Getting Started' })).toHaveAttribute(
      'href',
      '/getting-started',
    );
    expect(screen.queryByRole('link', { name: 'Deep Dive' })).toBeNull();
    expect(screen.getByText('Deep Dive')).toHaveClass('breadcrumbs__link');
  });

  it('renders the home crumb only when there is a home page route', () => {
    mockBreadcrumbs = trail();
    const { unmount } = render(<DocBreadcrumbsWrapper />);
    expect(screen.queryByRole('link', { name: 'Home page' })).toBeNull();
    unmount();

    mockHomePageRoute = { path: '/' };
    render(<DocBreadcrumbsWrapper />);
    expect(screen.getByRole('link', { name: 'Home page' })).toHaveAttribute('href', '/');
  });

  it('has no accessibility violations', async () => {
    mockBreadcrumbs = trail();
    mockHomePageRoute = { path: '/' };
    const { container } = render(<DocBreadcrumbsWrapper />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
