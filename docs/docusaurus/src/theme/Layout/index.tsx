import React, { useEffect } from 'react';
import { useLocation } from '@docusaurus/router';
import Layout from '@theme-original/Layout';
import type LayoutType from '@theme/Layout';
import type { WrapperProps } from '@docusaurus/types';

type Props = WrapperProps<typeof LayoutType>;

// The classic layout's skip-link destination; a plain div with no landmark role.
const SKIP_TO_CONTENT_FALLBACK_ID = '__docusaurus_skipToContent_fallback';

// Module scope so the initial-load guard survives Layout remounts across layout
// boundaries and resets only on a full document load.
let hasCompletedInitialLoad = false;

export function resetInitialLoadForTests(): void {
  hasCompletedInitialLoad = false;
}

export const isSearchRoute = (pathname: string): boolean => /(^|\/)search\/?$/.test(pathname);

/**
 * Moves focus to the main landmark after client navigation (WCAG 2.4.3) and gives
 * the search route, whose upstream page renders no landmark, a main target for
 * the skip link.
 */
export default function LayoutWrapper(props: Props): React.ReactElement {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    const fallback = document.getElementById(SKIP_TO_CONTENT_FALLBACK_ID);
    if (!fallback) {
      return undefined;
    }
    if (!isSearchRoute(pathname) || document.querySelector('main')) {
      if (fallback.getAttribute('role') === 'main') {
        fallback.removeAttribute('role');
      }
      return undefined;
    }
    fallback.setAttribute('role', 'main');
    return () => {
      fallback.removeAttribute('role');
    };
  }, [pathname]);

  useEffect(() => {
    // Skip the initial page load and in-page anchor navigation.
    if (!hasCompletedInitialLoad) {
      hasCompletedInitialLoad = true;
      return;
    }
    if (hash) {
      return;
    }

    const main = document.querySelector('main, [role="main"]');
    if (main instanceof HTMLElement) {
      if (main.getAttribute('tabindex') !== '-1') {
        main.setAttribute('tabindex', '-1');
      }
      window.requestAnimationFrame(() => {
        main.focus({ preventScroll: true });
      });
    }
  }, [pathname, hash]);

  return <Layout {...props} />;
}
