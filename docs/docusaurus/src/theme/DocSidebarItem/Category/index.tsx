// Based on @docusaurus/theme-classic 3.10.2 lib/theme/DocSidebarItem/Category/index.js,
// copyright Facebook, Inc. and affiliates, MIT license.
import React, { useEffect, useMemo } from 'react';
import clsx from 'clsx';
import {
  ThemeClassNames,
  useThemeConfig,
  usePrevious,
  Collapsible,
  useCollapsible,
} from '@docusaurus/theme-common';
import { isSamePath } from '@docusaurus/theme-common/internal';
import {
  isActiveSidebarItem,
  useDocSidebarItemsExpandedState,
  useVisibleSidebarItems,
} from '@docusaurus/plugin-content-docs/client';
import type {
  PropSidebarItem,
  PropSidebarItemCategory,
  PropSidebarItemLink,
} from '@docusaurus/plugin-content-docs';
import { translate } from '@docusaurus/Translate';
import DocSidebarItems from '@theme/DocSidebarItems';
import DocSidebarItemLink from '@theme/DocSidebarItem/Link';

type Props = {
  item: PropSidebarItemCategory;
  onItemClick?: (item: PropSidebarItem) => void;
  activePath: string;
  level: number;
  index: number;
  [key: string]: unknown;
};

export const OVERVIEW_LABEL = 'Overview';

function useAutoExpandActiveCategory({
  isActive,
  collapsed,
  updateCollapsed,
  activePath,
}: {
  isActive: boolean;
  collapsed: boolean;
  updateCollapsed: (toCollapsed?: boolean) => void;
  activePath: string;
}): void {
  const wasActive = usePrevious(isActive);
  const previousActivePath = usePrevious(activePath);
  useEffect(() => {
    const justBecameActive = isActive && !wasActive;
    const stillActiveButPathChanged = isActive && wasActive && activePath !== previousActivePath;
    if ((justBecameActive || stillActiveButPathChanged) && collapsed) {
      updateCollapsed(false);
    }
  }, [isActive, wasActive, collapsed, updateCollapsed, activePath, previousActivePath]);
}

/**
 * The category header only discloses, so a category's landing page is listed as
 * an "Overview" first child whose accessible name includes the category label
 * (WCAG 2.5.3). Existing children that point at the same page are replaced.
 */
export function withOverviewItem(item: PropSidebarItemCategory): PropSidebarItem[] {
  const { href, items, label, linkUnlisted } = item;
  if (!href || linkUnlisted) {
    return items;
  }
  const overview: PropSidebarItemLink = {
    type: 'link',
    label: OVERVIEW_LABEL,
    href,
    docId: (item as { docId?: string }).docId,
    unlisted: false,
    customProps: { accessibleName: `${OVERVIEW_LABEL}: ${label}` },
  };
  const rest = items.filter((child) => !(child.type === 'link' && isSamePath(child.href, href)));
  return [overview, ...rest];
}

function DocSidebarItemCategoryEmpty({ item, ...props }: Props): React.ReactElement | null {
  if (typeof item.href !== 'string') {
    return null;
  }
  const { type, collapsed, collapsible, items, linkUnlisted, ...forwardableProps } = item;
  const linkItem = { type: 'link', ...forwardableProps } as PropSidebarItemLink;
  const linkProps = props as unknown as Omit<React.ComponentProps<typeof DocSidebarItemLink>, 'item'>;
  return <DocSidebarItemLink item={linkItem} {...linkProps} />;
}

function DocSidebarItemCategoryCollapsible({
  item,
  onItemClick,
  activePath,
  level,
  index,
  ...props
}: Props): React.ReactElement {
  const { label, collapsible, className } = item;
  const items = useMemo(() => withOverviewItem(item), [item]);
  const {
    docs: {
      sidebar: { autoCollapseCategories },
    },
  } = useThemeConfig();
  const isActive = isActiveSidebarItem(item, activePath);
  const { collapsed, setCollapsed } = useCollapsible({
    initialState: () => {
      if (!collapsible) {
        return false;
      }
      return isActive ? false : item.collapsed;
    },
  });
  const { expandedItem, setExpandedItem } = useDocSidebarItemsExpandedState();
  const updateCollapsed = (toCollapsed = !collapsed): void => {
    setExpandedItem(toCollapsed ? null : index);
    setCollapsed(toCollapsed);
  };

  useAutoExpandActiveCategory({ isActive, collapsed, updateCollapsed, activePath });

  useEffect(() => {
    if (collapsible && expandedItem != null && expandedItem !== index && autoCollapseCategories) {
      setCollapsed(true);
    }
  }, [collapsible, expandedItem, index, setCollapsed, autoCollapseCategories]);

  // Does not call onItemClick: in the mobile drawer that callback closes the drawer,
  // which suits navigation but discards the user's place for a disclosure toggle.
  const handleToggleClick = (): void => {
    updateCollapsed();
  };

  const toggleAriaLabel = !collapsed
    ? translate(
        {
          id: 'theme.DocSidebarItem.collapseCategoryAriaLabel',
          message: "Collapse sidebar category '{label}'",
          description: 'The ARIA label to collapse the sidebar category',
        },
        { label },
      )
    : translate(
        {
          id: 'theme.DocSidebarItem.expandCategoryAriaLabel',
          message: "Expand sidebar category '{label}'",
          description: 'The ARIA label to expand the sidebar category',
        },
        { label },
      );

  return (
    <li
      className={clsx(
        ThemeClassNames.docs.docSidebarItemCategory,
        ThemeClassNames.docs.docSidebarItemCategoryLevel(level),
        'menu__list-item',
        { 'menu__list-item--collapsed': collapsed },
        className,
      )}
    >
      {/* Never marked as the current page: the header only discloses, and the landing
          page is the Overview child, which carries the current-page state. */}
      <div className="menu__list-item-collapsible">
        {/*
          A native button gives Enter and Space activation and button semantics.
          aria-controls is omitted because the lazy Collapsible renders no target
          until first opened, and a reference to a missing id is worse than none.
        */}
        <button
          type="button"
          className={clsx('clean-btn', 'menu__link', {
            'menu__link--sublist': collapsible,
            'menu__link--sublist-caret': collapsible,
            'menu__link--active': isActive,
          })}
          onClick={handleToggleClick}
          aria-expanded={collapsible ? !collapsed : undefined}
          aria-label={toggleAriaLabel}
          {...props}
        >
          <span title={label}>{label}</span>
        </button>
      </div>
      <Collapsible lazy as="ul" className="menu__list" collapsed={collapsed}>
        <DocSidebarItems
          items={items}
          tabIndex={collapsed ? -1 : 0}
          onItemClick={onItemClick}
          activePath={activePath}
          level={level + 1}
        />
      </Collapsible>
    </li>
  );
}

export default function DocSidebarItemCategory(props: Props): React.ReactElement | null {
  const visibleChildren = useVisibleSidebarItems(props.item.items, props.activePath);
  if (visibleChildren.length === 0) {
    return <DocSidebarItemCategoryEmpty {...props} />;
  }
  return <DocSidebarItemCategoryCollapsible {...props} />;
}
