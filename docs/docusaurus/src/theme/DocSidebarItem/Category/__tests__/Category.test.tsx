import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import type {
  PropSidebarItem,
  PropSidebarItemCategory,
  PropSidebarItemLink,
} from '@docusaurus/plugin-content-docs';
import DocSidebarItemCategory, { OVERVIEW_LABEL, withOverviewItem } from '../index';

expect.extend(toHaveNoViolations);

const mockExpandedState: { expandedItem: number | null; setExpandedItem: jest.Mock } = {
  expandedItem: null,
  setExpandedItem: jest.fn(),
};
let mockAutoCollapseCategories = false;

jest.mock(
  '@docusaurus/theme-common',
  () => {
    const ReactModule = jest.requireActual<typeof import('react')>('react');
    return {
      ThemeClassNames: {
        docs: {
          docSidebarItemCategory: 'theme-doc-sidebar-item-category',
          docSidebarItemCategoryLevel: (level: number) => `theme-doc-sidebar-item-category-level-${level}`,
        },
      },
      useThemeConfig: () => ({ docs: { sidebar: { autoCollapseCategories: mockAutoCollapseCategories } } }),
      usePrevious: <T,>(value: T): T | undefined => {
        const ref = ReactModule.useRef<T | undefined>(undefined);
        ReactModule.useEffect(() => {
          ref.current = value;
        });
        return ref.current;
      },
      useCollapsible: ({ initialState }: { initialState: boolean | (() => boolean) }) => {
        const [collapsed, setCollapsed] = ReactModule.useState(initialState);
        return { collapsed, setCollapsed };
      },
      Collapsible: ({
        as: As = 'div',
        collapsed,
        className,
        children,
      }: {
        as?: React.ElementType;
        collapsed: boolean;
        className?: string;
        children: React.ReactNode;
        lazy?: boolean;
      }) => (collapsed ? null : <As className={className}>{children}</As>),
    };
  },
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

jest.mock(
  '@docusaurus/plugin-content-docs/client',
  () => {
    type Item = { type: string; href?: string; items?: Item[]; unlisted?: boolean };
    const isActive = (item: Item, activePath: string): boolean =>
      item.href === activePath || (item.items ?? []).some((child) => isActive(child, activePath));
    return {
      isActiveSidebarItem: isActive,
      useDocSidebarItemsExpandedState: () => mockExpandedState,
      useVisibleSidebarItems: (items: Item[]) => items.filter((item) => !item.unlisted),
    };
  },
  { virtual: true },
);

jest.mock(
  '@docusaurus/Translate',
  () => ({
    translate: ({ message }: { message: string }, values: Record<string, string> = {}) =>
      message.replace(/\{(\w+)\}/g, (_match, key: string) => values[key]),
  }),
  { virtual: true },
);

function link(label: string, href: string, overrides: Partial<PropSidebarItemLink> = {}): PropSidebarItemLink {
  return { type: 'link', label, href, unlisted: false, ...overrides };
}

function category(overrides: Partial<PropSidebarItemCategory> = {}): PropSidebarItemCategory {
  return {
    type: 'category',
    label: 'Getting Started',
    href: '/getting-started',
    collapsed: true,
    collapsible: true,
    items: [link('Getting Started', '/getting-started/'), link('Install', '/getting-started/install')],
    ...overrides,
  };
}

type CategoryProps = React.ComponentProps<typeof DocSidebarItemCategory>;

function renderCategory(props: Partial<CategoryProps> = {}) {
  const allProps: CategoryProps = {
    item: category(),
    activePath: '/docs/elsewhere',
    level: 1,
    index: 0,
    ...props,
  };
  const view = render(
    <nav aria-label="Docs sidebar">
      <ul className="menu__list">
        <DocSidebarItemCategory {...allProps} />
      </ul>
    </nav>,
  );
  return {
    ...view,
    rerenderWith: (next: Partial<CategoryProps>) =>
      view.rerender(
        <nav aria-label="Docs sidebar">
          <ul className="menu__list">
            <DocSidebarItemCategory {...allProps} {...next} />
          </ul>
        </nav>,
      ),
  };
}

beforeEach(() => {
  mockExpandedState.expandedItem = null;
  mockExpandedState.setExpandedItem.mockClear();
  mockAutoCollapseCategories = false;
});

describe('withOverviewItem', () => {
  it('prepends an Overview link named with the category label and drops same-href children', () => {
    const item = category({
      items: [
        link('Getting Started', '/getting-started/'),
        link('Install', '/getting-started/install'),
        category({ label: 'Nested', href: '/getting-started', items: [] }),
      ],
    });
    (item as PropSidebarItemCategory & { docId?: string }).docId = 'getting-started/README';

    const result = withOverviewItem(item);

    expect(result[0]).toEqual({
      type: 'link',
      label: OVERVIEW_LABEL,
      href: '/getting-started',
      docId: 'getting-started/README',
      unlisted: false,
      customProps: { accessibleName: 'Overview: Getting Started' },
    });
    expect(result.slice(1).map((child: PropSidebarItem) => (child.type === 'html' ? '' : child.label))).toEqual([
      'Install',
      'Nested',
    ]);
  });

  it('returns the items unchanged when the category has no landing page', () => {
    const item = category({ href: undefined });
    expect(withOverviewItem(item)).toBe(item.items);
  });

  it('returns the items unchanged when the landing page is unlisted', () => {
    const item = category({ linkUnlisted: true });
    expect(withOverviewItem(item)).toBe(item.items);
  });
});

describe('DocSidebarItemCategory', () => {
  it('renders the category header as a native disclosure button', () => {
    renderCategory();
    const button = screen.getByRole('button', { name: "Expand sidebar category 'Getting Started'" });
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveAttribute('aria-controls');
    expect(button).toHaveClass('menu__link--sublist', 'menu__link--sublist-caret');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('toggles aria-expanded and its label without calling onItemClick', () => {
    const onItemClick = jest.fn();
    renderCategory({ onItemClick, index: 3 });
    const button = screen.getByRole('button', { name: "Expand sidebar category 'Getting Started'" });

    fireEvent.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAccessibleName("Collapse sidebar category 'Getting Started'");
    expect(mockExpandedState.setExpandedItem).toHaveBeenLastCalledWith(3);

    fireEvent.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(mockExpandedState.setExpandedItem).toHaveBeenLastCalledWith(null);
    expect(onItemClick).not.toHaveBeenCalled();
  });

  it('lists an Overview link first and removes the duplicate landing link', () => {
    renderCategory();
    fireEvent.click(screen.getByRole('button'));

    const links = screen.getAllByRole('link');
    expect(links.map((element) => element.textContent)).toEqual(['Overview', 'Install']);
    expect(links[0]).toHaveAccessibleName('Overview: Getting Started');
    expect(links[0]).toHaveAttribute('href', '/getting-started');
    expect(links[0]).toHaveAttribute('tabindex', '0');
  });

  it('expands initially and marks itself active when the active path is inside', () => {
    renderCategory({ activePath: '/getting-started/install' });
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveClass('menu__link--active');
  });

  it('never marks the disclosure header as the current page', () => {
    renderCategory({ activePath: '/getting-started/' });
    const button = screen.getByRole('button');
    expect(button.parentElement).toHaveClass('menu__list-item-collapsible');
    expect(button.parentElement).not.toHaveClass('menu__list-item-collapsible--active');
    expect(button).not.toHaveAttribute('aria-current');
  });

  it('auto-expands when navigation moves into the category', () => {
    const view = renderCategory();
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'false');

    view.rerenderWith({ activePath: '/getting-started/install' });

    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('auto-expands again when the active path changes within a collapsed active category', () => {
    const view = renderCategory({ activePath: '/getting-started/install' });
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'false');

    view.rerenderWith({ activePath: '/getting-started/' });

    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('collapses when another category expands and autoCollapseCategories is on', () => {
    mockAutoCollapseCategories = true;
    mockExpandedState.expandedItem = 2;
    renderCategory({ item: category({ collapsed: false }), index: 0 });
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'false');
  });

  it('stays expanded when autoCollapseCategories is off', () => {
    mockExpandedState.expandedItem = 2;
    renderCategory({ item: category({ collapsed: false }), index: 0 });
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('omits aria-expanded and stays open for non-collapsible categories', () => {
    renderCategory({ item: category({ collapsible: false, className: 'extra-class' }) });
    const button = screen.getByRole('button');
    expect(button).not.toHaveAttribute('aria-expanded');
    expect(button).not.toHaveClass('menu__link--sublist');
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(button.closest('li')).toHaveClass('extra-class', 'theme-doc-sidebar-item-category-level-1');
  });

  it('renders an empty category with a landing page as a link', () => {
    renderCategory({
      item: category({ items: [link('Hidden', '/hidden', { unlisted: true })] }),
    });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Getting Started' })).toHaveAttribute('href', '/getting-started');
  });

  it('renders nothing for an empty category without a landing page', () => {
    renderCategory({ item: category({ href: undefined, items: [] }) });
    expect(within(screen.getByRole('navigation')).queryByRole('listitem')).toBeNull();
  });

  it.each([false, true])('has no accessibility violations (expanded: %p)', async (expanded) => {
    const { container } = renderCategory();
    if (expanded) {
      fireEvent.click(screen.getByRole('button'));
    }
    expect(await axe(container)).toHaveNoViolations();
  });
});
