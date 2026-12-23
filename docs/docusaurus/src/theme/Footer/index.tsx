// Derived from @docusaurus/theme-classic/lib/theme/Footer/index.js and
// Footer/Links/MultiColumn/index.js, copyright Facebook, Inc. and affiliates, MIT license.
import React from 'react';
import clsx from 'clsx';
import { useThemeConfig, ThemeClassNames } from '@docusaurus/theme-common';
import LinkItem from '@theme-original/Footer/LinkItem';
import FooterLogo from '@theme-original/Footer/Logo';
import FooterCopyright from '@theme-original/Footer/Copyright';
import FooterLayout from '@theme-original/Footer/Layout';

type FooterLinkItem = {
  label?: string;
  to?: string;
  href?: string;
  html?: string;
  [key: string]: unknown;
};

type FooterColumn = {
  title: string | null;
  className?: string;
  items: FooterLinkItem[];
};

type FooterLinksProp = Array<FooterColumn | FooterLinkItem>;

const isMultiColumn = (links: FooterLinksProp): links is FooterColumn[] =>
  links.length > 0 && 'title' in links[0];

/** Footer link columns whose lists are labelled by their visible column titles. */
export function FooterLinks({ links }: { links?: FooterLinksProp }): React.ReactElement | null {
  if (!links || links.length === 0) {
    return null;
  }

  if (isMultiColumn(links)) {
    return (
      <div className="row footer__links">
        {links.map((column, index) => {
          const headingId = `footer-column-title-${index}`;
          return (
            <div
              key={index}
              className={clsx(ThemeClassNames.layout.footer.column, 'col footer__col', column.className)}
            >
              <h3 id={headingId} className="footer__title">
                {column.title}
              </h3>
              <ul className="footer__items clean-list" aria-labelledby={headingId}>
                {column.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="footer__item">
                    {item.html ? (
                      <div dangerouslySetInnerHTML={{ __html: item.html }} />
                    ) : (
                      <LinkItem item={item as never} />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="footer__links">
      <ul className="footer__items clean-list">
        {links.map((item, index) => (
          <li key={index} className="footer__item">
            <LinkItem item={item as never} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Footer with labelled link groups under a visually hidden "Site footer" h2, which
 * keeps the heading outline coherent before the h3 column titles (WCAG 1.3.1).
 */
export default function FooterWrapper(): React.ReactElement | null {
  const { footer } = useThemeConfig();
  if (!footer) {
    return null;
  }

  const { copyright, links, logo, style } = footer;
  const footerLinks = links as unknown as FooterLinksProp;
  return (
    <FooterLayout
      style={style}
      links={
        footerLinks &&
        footerLinks.length > 0 && (
          <>
            <h2 className="ea-sr-only">Site footer</h2>
            <FooterLinks links={footerLinks} />
          </>
        )
      }
      logo={logo && <FooterLogo logo={logo} />}
      copyright={copyright && <FooterCopyright copyright={copyright} />}
    />
  );
}
