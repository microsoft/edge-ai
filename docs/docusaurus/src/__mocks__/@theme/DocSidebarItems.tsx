import React from 'react';
import type { PropSidebarItem } from '@docusaurus/plugin-content-docs';

export default function DocSidebarItems({
  items,
  tabIndex,
}: {
  items: readonly PropSidebarItem[];
  tabIndex?: number;
  [key: string]: unknown;
}) {
  return (
    <>
      {items.map((item, index) => (
        <li key={index}>
          {item.type === 'html' ? (
            <span>{item.value}</span>
          ) : (
            <a
              href={item.href ?? '#'}
              tabIndex={tabIndex}
              aria-label={item.customProps?.accessibleName as string | undefined}
            >
              {item.label}
            </a>
          )}
        </li>
      ))}
    </>
  );
}
