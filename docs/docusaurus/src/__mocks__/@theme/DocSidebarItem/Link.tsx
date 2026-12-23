import React from 'react';
import type { PropSidebarItemLink } from '@docusaurus/plugin-content-docs';

export default function DocSidebarItemLink({
  item,
  'aria-label': ariaLabel,
}: {
  item: PropSidebarItemLink;
  'aria-label'?: string;
  [key: string]: unknown;
}) {
  return (
    <li className="menu__list-item">
      <a className="menu__link" href={item.href} aria-label={ariaLabel}>
        {item.label}
      </a>
    </li>
  );
}
