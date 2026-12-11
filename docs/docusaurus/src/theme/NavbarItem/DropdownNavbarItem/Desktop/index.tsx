// Derived from @docusaurus/theme-classic/lib/theme/NavbarItem/DropdownNavbarItem/Desktop 3.10.2, copyright Facebook, Inc. and affiliates, MIT license.
import React, { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import Link from '@docusaurus/Link';
import type { Props } from '@theme/NavbarItem/DropdownNavbarItem/Desktop';

type FocusTarget = 'first' | 'last';

interface MenuItemProps {
  readonly to?: string;
  readonly href?: string;
  readonly label?: ReactNode;
  readonly children?: ReactNode;
  readonly onClick?: React.MouseEventHandler<HTMLAnchorElement>;
}

export function resolveMenuItemHref(item: MenuItemProps): string | undefined {
  return item.to || item.href || undefined;
}

/** Returns the menu item index a roving-focus key moves to, or null for other keys. */
export function getNextMenuIndex(key: string, index: number, count: number): number | null {
  if (count === 0) {
    return null;
  }
  switch (key) {
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/**
 * Desktop navbar dropdown implemented as a WAI-ARIA APG menu button: a real
 * button controls a role="menu" list with roving tabindex, rendered only while
 * open so aria-controls never references a missing element.
 */
export default function DropdownNavbarItemDesktop({
  items,
  position,
  className,
  onClick,
  children,
  label,
}: Props): ReactNode {
  const dropdownRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const pendingFocusRef = useRef<FocusTarget | null>(null);
  const pendingFocusFrameRef = useRef<number | null>(null);
  const menuId = useId();
  const [showDropdown, setShowDropdown] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  // Roving tabindex: only the active item is in the tab sequence.
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!showDropdown || !target) {
      return undefined;
    }

    const frameId = window.requestAnimationFrame(() => {
      pendingFocusFrameRef.current = null;
      pendingFocusRef.current = null;
      const menuItems = itemRefs.current.filter((item): item is HTMLAnchorElement => item !== null);
      const item = target === 'last' ? menuItems[menuItems.length - 1] : menuItems[0];
      item?.focus({ preventScroll: true });
    });
    pendingFocusFrameRef.current = frameId;

    return () => {
      if (pendingFocusFrameRef.current !== null) {
        window.cancelAnimationFrame(pendingFocusFrameRef.current);
        pendingFocusFrameRef.current = null;
      }
      pendingFocusRef.current = null;
    };
  }, [showDropdown, focusRequest]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent | FocusEvent): void => {
      if (!dropdownRef.current || dropdownRef.current.contains(event.target as Node)) {
        return;
      }
      setShowDropdown(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('focusin', handleClickOutside);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('focusin', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (!showDropdown) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowDropdown(false);
        toggleRef.current?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showDropdown]);

  const openDropdown = (focusTarget?: FocusTarget): void => {
    setActiveIndex(focusTarget === 'last' ? Math.max(items.length - 1, 0) : 0);
    setShowDropdown(true);
    if (focusTarget) {
      pendingFocusRef.current = focusTarget;
      setFocusRequest((value) => value + 1);
    }
  };

  const closeDropdown = (restoreFocus = false): void => {
    setShowDropdown(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        toggleRef.current?.focus();
      });
    }
  };

  const handleToggleClick = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault();
    if (showDropdown) {
      setShowDropdown(false);
    } else {
      openDropdown('first');
    }
    onClick?.(event as unknown as React.MouseEvent<HTMLAnchorElement>);
  };

  const handleToggleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (showDropdown && pendingFocusRef.current) {
      const menuItems = itemRefs.current.filter((item): item is HTMLAnchorElement => item !== null);

      if (event.key === 'Tab') {
        setShowDropdown(false);
        return;
      }

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (pendingFocusFrameRef.current !== null) {
          window.cancelAnimationFrame(pendingFocusFrameRef.current);
          pendingFocusFrameRef.current = null;
        }
        pendingFocusRef.current = null;
        menuItems[activeIndex]?.click();
        return;
      }

      const nextIndex = getNextMenuIndex(event.key, activeIndex, menuItems.length);
      if (nextIndex !== null) {
        event.preventDefault();
        if (pendingFocusFrameRef.current !== null) {
          window.cancelAnimationFrame(pendingFocusFrameRef.current);
          pendingFocusFrameRef.current = null;
        }
        pendingFocusRef.current = null;
        setActiveIndex(nextIndex);
        menuItems[nextIndex]?.focus({ preventScroll: true });
        return;
      }
    }

    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
      event.preventDefault();
      openDropdown('first');
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openDropdown('last');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeDropdown(true);
    }
  };

  const handleMenuItemKeyDown = (event: React.KeyboardEvent<HTMLAnchorElement>, index: number): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDropdown(true);
      return;
    }
    // Tab and Shift+Tab close the menu after the browser's own focus move, so the
    // focused item is not unmounted before the move.
    if (event.key === 'Tab') {
      window.setTimeout(() => setShowDropdown(false), 0);
      return;
    }
    const menuItems = itemRefs.current.filter((item): item is HTMLAnchorElement => item !== null);
    const nextIndex = getNextMenuIndex(event.key, index, menuItems.length);
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    setActiveIndex(nextIndex);
    menuItems[nextIndex]?.focus();
  };

  return (
    <div
      ref={dropdownRef}
      className={clsx('navbar__item', 'dropdown', 'dropdown--hoverable', {
        'dropdown--right': position === 'right',
        'dropdown--show': showDropdown,
      })}
      onMouseEnter={() => openDropdown()}
      onMouseLeave={() => setShowDropdown(false)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setShowDropdown(false);
        }
      }}>
      <button
        ref={toggleRef}
        type="button"
        className={clsx('navbar__link', className)}
        aria-haspopup="menu"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? menuId : undefined}
        onClick={handleToggleClick}
        onKeyDown={handleToggleKeyDown}>
        {children ?? label}
      </button>
      {showDropdown ? (
        <ul id={menuId} className="dropdown__menu" role="menu" aria-label={typeof label === 'string' ? label : undefined}>
          {items.map((childItemProps, index) => {
            const item = childItemProps as MenuItemProps;
            const childHref = resolveMenuItemHref(item);

            return (
              <li key={index} role="none">
                <Link
                  className="dropdown__link"
                  to={childHref}
                  href={childHref}
                  role="menuitem"
                  tabIndex={index === activeIndex ? 0 : -1}
                  ref={(node: HTMLAnchorElement | null) => {
                    itemRefs.current[index] = node;
                  }}
                  onClick={(event) => {
                    setShowDropdown(false);
                    item.onClick?.(event);
                  }}
                  onKeyDown={(event) => handleMenuItemKeyDown(event, index)}>
                  {item.label ?? item.children}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
