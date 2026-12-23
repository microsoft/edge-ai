// Derived from @docusaurus/theme-classic 3.10.2 lib/theme/DocBreadcrumbs/index.js,
// copyright Facebook, Inc. and affiliates, MIT license.
import React from 'react';
import clsx from 'clsx';
import { ThemeClassNames } from '@docusaurus/theme-common';
import { useSidebarBreadcrumbs } from '@docusaurus/plugin-content-docs/client';
import type { PropSidebarBreadcrumbsItem } from '@docusaurus/plugin-content-docs';
import { useHomePageRoute } from '@docusaurus/theme-common/internal';
import Link from '@docusaurus/Link';
import { translate } from '@docusaurus/Translate';
import HomeBreadcrumbItem from '@theme-original/DocBreadcrumbs/Items/Home';
import DocBreadcrumbsStructuredData from '@theme-original/DocBreadcrumbs/StructuredData';
import styles from '@docusaurus/theme-classic/lib/theme/DocBreadcrumbs/styles.module.css';

function BreadcrumbsItemLink({
  children,
  href,
  isLast,
}: {
  children: React.ReactNode;
  href?: string;
  isLast: boolean;
}): React.ReactElement {
  const className = 'breadcrumbs__link';
  if (isLast) {
    return (
      <span className={className} aria-current="page">
        {children}
      </span>
    );
  }
  return href ? (
    <Link className={className} href={href}>
      <span>{children}</span>
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}

/** Category crumbs link to the category landing page, or its README first child when it has none. */
export function landingHref(item: PropSidebarBreadcrumbsItem): string | undefined {
  if (item.type === 'category' && item.linkUnlisted) {
    return undefined;
  }
  if (item.href) {
    return item.href;
  }
  const first = item.type === 'category' ? item.items?.[0] : undefined;
  return first?.type === 'link' && !first.unlisted && /\/README$/.test(first.docId ?? '')
    ? first.href
    : undefined;
}

/** Breadcrumbs as a named navigation with aria-current on the current page. */
export default function DocBreadcrumbsWrapper(): React.ReactElement | null {
  const breadcrumbs = useSidebarBreadcrumbs();
  const homePageRoute = useHomePageRoute();
  if (!breadcrumbs) {
    return null;
  }

  return (
    <>
      <DocBreadcrumbsStructuredData breadcrumbs={breadcrumbs} />
      <nav
        className={clsx(ThemeClassNames.docs.docBreadcrumbs, styles.breadcrumbsContainer)}
        aria-label={translate({
          id: 'theme.docs.breadcrumbs.navAriaLabel',
          message: 'Breadcrumbs',
          description: 'The ARIA label for the breadcrumbs',
        })}
      >
        <ul className="breadcrumbs">
          {homePageRoute && <HomeBreadcrumbItem />}
          {breadcrumbs.map((item, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <li
                key={idx}
                className={clsx('breadcrumbs__item', { 'breadcrumbs__item--active': isLast })}
              >
                <BreadcrumbsItemLink href={landingHref(item)} isLast={isLast}>
                  {item.label}
                </BreadcrumbsItemLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
