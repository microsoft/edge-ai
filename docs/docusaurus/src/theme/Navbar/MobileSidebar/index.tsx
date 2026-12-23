import React, { useEffect, useRef } from 'react';
import MobileSidebar from '@theme-original/Navbar/MobileSidebar';
import type MobileSidebarType from '@theme/Navbar/MobileSidebar';
import type { WrapperProps } from '@docusaurus/types';
import { useNavbarMobileSidebar } from '@docusaurus/theme-common/internal';

type Props = WrapperProps<typeof MobileSidebarType>;

const DRAWER_SELECTOR = '.navbar-sidebar';
const TOGGLE_SELECTOR = '.navbar__toggle';
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Rendered, tabbable controls inside the drawer; the hidden menu panel's controls have no boxes. */
export function drawerFocusables(drawer: ParentNode): HTMLElement[] {
  return Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getClientRects().length > 0 && window.getComputedStyle(element).visibility !== 'hidden',
  );
}

/**
 * Keeps keyboard focus inside the open mobile drawer, which covers the page:
 * focus moves into it on open, Tab wraps within it, Escape closes it, and on
 * close focus returns to the menu toggle instead of falling to <body> or onto
 * controls hidden behind the drawer (WCAG 2.1.2, 2.4.3, 2.4.11).
 */
export function useMobileDrawerFocus(): void {
  const { shown, toggle } = useNavbarMobileSidebar();
  const wasShown = useRef(false);

  useEffect(() => {
    if (!shown) {
      if (wasShown.current) {
        wasShown.current = false;
        const active = document.activeElement;
        if (!active || active === document.body || active.closest(DRAWER_SELECTOR)) {
          document.querySelector<HTMLElement>(TOGGLE_SELECTOR)?.focus();
        }
      }
      return undefined;
    }
    wasShown.current = true;

    const frame = window.requestAnimationFrame(() => {
      const drawer = document.querySelector(DRAWER_SELECTOR);
      if (drawer && !drawer.contains(document.activeElement)) {
        drawerFocusables(drawer)[0]?.focus();
      }
    });

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        toggle();
        return;
      }
      const drawer = document.querySelector(DRAWER_SELECTOR);
      if (event.key !== 'Tab' || !drawer) {
        return;
      }
      const focusables = drawerFocusables(drawer);
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!active || !drawer.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [shown, toggle]);
}

/** Mobile navigation drawer with dialog-style keyboard focus management. */
export default function MobileSidebarWrapper(props: Props): React.ReactElement {
  useMobileDrawerFocus();
  return <MobileSidebar {...props} />;
}
