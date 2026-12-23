import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import type {
  PropNavigationLink,
  PropSidebarItem,
  PropSidebarItemCategory,
  PropSidebarItemLink,
} from '@docusaurus/plugin-content-docs';
import DocItemPaginator, { resolveAdjacent, sidebarDestinations } from '../index';

expect.extend(toHaveNoViolations);

let mockMetadata: { permalink: string; previous?: PropNavigationLink; next?: PropNavigationLink };
let mockSidebar: { items: PropSidebarItem[] } | null;

jest.mock(
  '@docusaurus/plugin-content-docs/client',
  () => ({
    useDoc: () => ({ metadata: mockMetadata }),
    useDocsSidebar: () => mockSidebar,
  }),
  { virtual: true },
);

jest.mock(
  '@docusaurus/theme-common/internal',
  () => ({
    isSamePath: (first: string | undefined, second: string | undefined) => {
      const normalize = (path: string | undefined) =>
        (!path || path.endsWith('/') ? path : `${path}/`)?.toLowerCase();
      return normalize(first) === normalize(second);
    },
  }),
  { virtual: true },
);

function link(label: string, href: string, overrides: Partial<PropSidebarItemLink> = {}): PropSidebarItemLink {
  return { type: 'link', label, href, unlisted: false, ...overrides };
}

function category(
  label: string,
  items: PropSidebarItem[],
  overrides: Partial<PropSidebarItemCategory> = {},
): PropSidebarItemCategory {
  return { type: 'category', label, items, collapsed: true, collapsible: true, ...overrides };
}

const nav = (title: string, permalink: string): PropNavigationLink => ({ title, permalink });

const sidebarItems: PropSidebarItem[] = [
  link('Home', '/'),
  category(
    'Getting Started',
    [
      link('Getting Started', '/getting-started/'),
      link('General user', '/getting-started/general-user'),
      link('Hidden', '/getting-started/hidden', { unlisted: true }),
      link('External', 'https://example.com/docs'),
      { type: 'html', value: '<hr />' },
    ],
    { href: '/getting-started' },
  ),
  category('Unlisted landing', [link('Child', '/unlisted/child')], { href: '/unlisted', linkUnlisted: true }),
  category('No landing', [category('Nested', [link('Deep', '/nested/deep')], { href: '/nested' })]),
];

beforeEach(() => {
  mockSidebar = { items: sidebarItems };
  mockMetadata = { permalink: '/getting-started' };
});

describe('sidebarDestinations', () => {
  it('lists category landing pages before their children in reading order', () => {
    expect(sidebarDestinations(sidebarItems)).toEqual([
      nav('Home', '/'),
      nav('Getting Started', '/getting-started'),
      nav('Getting Started', '/getting-started/'),
      nav('General user', '/getting-started/general-user'),
      nav('Child', '/unlisted/child'),
      nav('Nested', '/nested'),
      nav('Deep', '/nested/deep'),
    ]);
  });

  it('returns an empty list for an empty sidebar', () => {
    expect(sidebarDestinations([])).toEqual([]);
  });
});

describe('resolveAdjacent', () => {
  const destinations = sidebarDestinations(sidebarItems);

  it('returns undefined when there is no link', () => {
    expect(resolveAdjacent(undefined, '/getting-started', destinations, 1)).toBeUndefined();
  });

  it('keeps a link that points at another page', () => {
    const other = nav('General user', '/getting-started/general-user');
    expect(resolveAdjacent(other, '/getting-started', destinations, 1)).toBe(other);
  });

  it('replaces a self link with the next different page', () => {
    expect(resolveAdjacent(nav('Getting Started', '/getting-started/'), '/getting-started', destinations, 1)).toEqual(
      nav('General user', '/getting-started/general-user'),
    );
  });

  it('replaces a self link with the previous different page', () => {
    expect(resolveAdjacent(nav('Getting Started', '/getting-started/'), '/getting-started', destinations, -1)).toEqual(
      nav('Home', '/'),
    );
  });

  it('returns undefined when no different page exists in that direction', () => {
    expect(resolveAdjacent(nav('Deep', '/nested/deep'), '/nested/deep', destinations, 1)).toBeUndefined();
    expect(resolveAdjacent(nav('Home', '/'), '/', destinations, -1)).toBeUndefined();
  });

  it('returns undefined when the current page is not in the sidebar', () => {
    expect(resolveAdjacent(nav('Orphan', '/orphan'), '/orphan', destinations, 1)).toBeUndefined();
  });
});

describe('DocItemPaginator', () => {
  it('never links the current page to itself', () => {
    mockMetadata = {
      permalink: '/getting-started',
      previous: nav('Home', '/'),
      next: nav('Getting Started', '/getting-started/'),
    };
    render(<DocItemPaginator />);

    const pagination = screen.getByRole('navigation', { name: 'Docs pages' });
    expect(pagination).toHaveClass('docusaurus-mt-lg');
    const links = within(pagination).getAllByRole('link');
    expect(links.map((element) => element.getAttribute('href'))).toEqual(['/', '/getting-started/general-user']);
    expect(links[1]).toHaveTextContent('Next General user');
  });

  it('drops self links when there is no sidebar', () => {
    mockSidebar = null;
    mockMetadata = {
      permalink: '/getting-started',
      previous: nav('Home', '/'),
      next: nav('Getting Started', '/getting-started/'),
    };
    render(<DocItemPaginator />);

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/');
  });

  it('renders no links without adjacent pages', () => {
    render(<DocItemPaginator />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    mockMetadata = {
      permalink: '/getting-started',
      previous: nav('Home', '/'),
      next: nav('Getting Started', '/getting-started/'),
    };
    const { container } = render(<DocItemPaginator />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
