// Derived from @docusaurus/theme-classic 3.10.2 lib/theme/SkipToContent/index.js and
// @docusaurus/theme-common lib/utils/skipToContentUtils.js, copyright Facebook, Inc. and affiliates, MIT license.
import React from 'react';
import { translate } from '@docusaurus/Translate';
import { SkipToContentFallbackId } from '@docusaurus/theme-common';
import styles from '@docusaurus/theme-classic/lib/theme/SkipToContent/styles.module.css';

/** The main landmark, or the layout's skip target when a route renders no landmark. */
export function getSkipTarget(doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>('main, [role="main"]') ?? doc.getElementById(SkipToContentFallbackId);
}

/**
 * Focuses the skip target and keeps it programmatically focusable. Removing the
 * temporary tabindex, as upstream does, makes the browser drop focus to <body>.
 */
export function focusSkipTarget(target: HTMLElement): void {
  if (!target.hasAttribute('tabindex')) {
    target.setAttribute('tabindex', '-1');
  }
  target.focus();
}

const label = translate({
  id: 'theme.common.skipToMainContent',
  description: 'The skip to content label used for accessibility, allowing to rapidly navigate to main content with keyboard tab/enter navigation',
  message: 'Skip to main content',
});

/** Skip link that moves keyboard focus onto the main landmark (WCAG 2.4.1, 2.4.3). */
export default function SkipToContent(): React.ReactElement {
  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    const target = getSkipTarget();
    if (target) {
      event.preventDefault();
      focusSkipTarget(target);
    }
  };

  return (
    <div role="region" aria-label={label}>
      <a className={styles.skipToContent} href={`#${SkipToContentFallbackId}`} onClick={handleClick}>
        {label}
      </a>
    </div>
  );
}
