// Derived from @easyops-cn/docusaurus-search-local/dist/client/client/theme/SearchBar 0.55.3, copyright its authors, MIT license.
import React, { useEffect, useId, useRef, useState } from 'react';
import SearchBar from '@theme-original/SearchBar';

interface Props {
  readonly handleSearchBarToggle?: (expanded: boolean) => void;
}

export interface NavigatorPlatformInfo {
  readonly platform?: string;
  readonly userAgent?: string;
  readonly userAgentData?: { readonly platform?: string };
}

const APPLE_PLATFORM_PATTERN = /Mac|iPhone|iPad|iPod/i;

// Delay between the last keystroke and a result-count announcement; longer than
// ordinary inter-keystroke intervals so a typed query yields one announcement.
const ANNOUNCE_QUIET_MS = 400;
const ANNOUNCE_WRITE_MS = 60;

const FOOTER_SELECTOR = '[class*="hitFooter"]';
const FOOTER_ACTIVE_CLASS = 'search-footer-active';
const FOOTER_LINK_ID = 'search-footer-link';
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Returns true on macOS and iOS, where the search shortcut uses the Command key. */
export function isApplePlatform(
  nav: NavigatorPlatformInfo | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): boolean {
  if (!nav) {
    return false;
  }
  const hintedPlatform = nav.userAgentData?.platform;
  if (hintedPlatform) {
    return APPLE_PLATFORM_PATTERN.test(hintedPlatform);
  }
  return APPLE_PLATFORM_PATTERN.test(nav.platform ?? '') || APPLE_PLATFORM_PATTERN.test(nav.userAgent ?? '');
}

export function getShortcutDescription(isApple: boolean): string {
  return `Keyboard shortcut: ${isApple ? 'Command' : 'Control'} plus K`;
}

export function getResultCountMessage(count: number, query: string): string {
  return count === 0
    ? `No results for "${query}". Try a broader term or browse the documentation.`
    : `${count} result${count === 1 ? '' : 's'}`;
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/**
 * Replaces the clear button's text glyph with a decorative SVG cross. A symbol as
 * visible text is not a label (SC 2.5.3) and has no text contrast to measure
 * (SC 1.4.3), so the button's only name is its aria-label.
 */
export function replaceClearGlyph(button: Element): void {
  if (button.querySelector('svg')) {
    return;
  }
  const icon = document.createElementNS(SVG_NAMESPACE, 'svg');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');
  icon.setAttribute('width', '12');
  icon.setAttribute('height', '12');
  icon.setAttribute('viewBox', '0 0 12 12');
  const cross = document.createElementNS(SVG_NAMESPACE, 'path');
  cross.setAttribute('d', 'M2 2l8 8M10 2l-8 8');
  cross.setAttribute('stroke', 'currentColor');
  cross.setAttribute('stroke-width', '1.5');
  cross.setAttribute('stroke-linecap', 'round');
  icon.appendChild(cross);
  button.replaceChildren(icon);
}

/**
 * Completes the WAI-ARIA combobox pattern on the plugin's navbar search input:
 * mirrors aria-owns onto aria-controls, makes the "See all results" footer a
 * listbox option reachable with the arrow keys, announces result counts, names
 * the clear button and makes its glyph decorative, describes the keyboard shortcut,
 * and removes the plugin's Tab trap and focus steals.
 */
export default function SearchBarWrapper(props: Props): React.ReactElement {
  const statusRef = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  // Server and first client render agree on "Control"; the platform is read after hydration.
  const [shortcutDescription, setShortcutDescription] = useState(() => getShortcutDescription(false));

  useEffect(() => {
    setShortcutDescription(getShortcutDescription(isApplePlatform()));
  }, []);

  useEffect(() => {
    const statusNode = statusRef.current;
    // The plugin's `.navbar__search` container renders immediately after the status node.
    const searchRoot = statusNode?.nextElementSibling;
    if (!statusNode || !(searchRoot instanceof HTMLElement) || !searchRoot.classList.contains('navbar__search')) {
      return undefined;
    }
    const root: HTMLElement = searchRoot;

    let lastResultCount: number | null = null;
    let lastQuery = '';
    let lastOpenState = false;
    let lastMessage: string | null = null;
    let announceTimer: number | undefined;
    let announceDelayTimer: number | undefined;
    let currentInput: HTMLInputElement | null = null;
    // Hashed CSS-module "cursor" class the plugin uses for the highlighted option.
    let footerActiveClass: string | null = null;
    let lastInputAt = 0;

    const noteUserInput = (): void => {
      lastInputAt = performance.now();
    };

    const clearStatusMessage = (): void => {
      window.clearTimeout(announceTimer);
      window.clearTimeout(announceDelayTimer);
      statusNode.textContent = '';
      lastMessage = null;
    };

    const announceResultCount = (count: number, query: string): void => {
      const message = getResultCountMessage(count, query);
      // Keyed on the query too, so a changed query with the same count is still announced.
      const messageKey = `${query}\u0000${message}`;
      window.clearTimeout(announceDelayTimer);

      // The quiet period is measured from the last keystroke, because keystrokes
      // that leave the trimmed query and count unchanged never reach this function.
      const flush = (): void => {
        const quietFor = performance.now() - lastInputAt;
        if (quietFor < ANNOUNCE_QUIET_MS) {
          announceDelayTimer = window.setTimeout(flush, ANNOUNCE_QUIET_MS - quietFor);
          return;
        }
        if (messageKey === lastMessage) {
          return;
        }
        lastMessage = messageKey;
        window.clearTimeout(announceTimer);
        announceTimer = window.setTimeout(() => {
          statusNode.textContent = message;
        }, ANNOUNCE_WRITE_MS);
      };
      announceDelayTimer = window.setTimeout(flush, ANNOUNCE_QUIET_MS);
    };

    const getSearchInput = (): HTMLInputElement | null =>
      root.querySelector<HTMLInputElement>('input.navbar__search-input');
    const getListbox = (): HTMLElement | null => root.querySelector<HTMLElement>('[role="listbox"]');
    const getFooterLink = (listbox: HTMLElement | null): HTMLAnchorElement | null =>
      listbox ? listbox.querySelector<HTMLAnchorElement>(`${FOOTER_SELECTOR} a`) : null;
    const getResultOptions = (listbox: HTMLElement | null): HTMLElement[] =>
      Array.from(listbox?.querySelectorAll<HTMLElement>('[role="option"]') ?? []).filter(
        (option) => !option.closest(FOOTER_SELECTOR),
      );
    const findCursor = (listbox: HTMLElement | null): { holder: HTMLElement | null; cls: string | null } => {
      const holder = listbox ? listbox.querySelector<HTMLElement>('[class*="cursor"]') : null;
      const cls = holder ? Array.from(holder.classList).find((name) => /cursor/i.test(name)) : undefined;
      return { holder, cls: cls ?? footerActiveClass };
    };

    // A user gesture's event keeps a non-NONE eventPhase only while it is being
    // dispatched, which separates the shortcut's synchronous focus() from the
    // plugin's asynchronous refocus after its index loads.
    let lastUserGesture: Event | null = null;
    const rememberUserGesture = (event: Event): void => {
      lastUserGesture = event;
    };
    document.addEventListener('keydown', rememberUserGesture, true);
    document.addEventListener('pointerdown', rememberUserGesture, true);
    const isUserGestureInFlight = (): boolean =>
      lastUserGesture !== null && lastUserGesture.eventPhase !== Event.NONE;

    // Suppresses the plugin's index-load focus() when focus has moved elsewhere
    // and no gesture requested it.
    let guardedInput: HTMLInputElement | null = null;
    const releaseRefocusGuard = (): void => {
      if (guardedInput) {
        Reflect.deleteProperty(guardedInput, 'focus');
        guardedInput = null;
      }
    };
    const applyRefocusGuard = (input: HTMLInputElement): void => {
      if (guardedInput === input) {
        return;
      }
      releaseRefocusGuard();
      const nativeFocus = HTMLElement.prototype.focus;
      input.focus = function guardedFocus(this: HTMLInputElement, options?: FocusOptions): void {
        if (document.activeElement !== this && !isUserGestureInFlight()) {
          return;
        }
        nativeFocus.call(this, options);
      };
      guardedInput = input;
    };

    // The plugin's close handler calls blur() after a native Tab has already moved
    // focus; ignoring blur() on an unfocused input keeps the browser's destination.
    // Escape also closes the popup through that handler, but per the APG combobox
    // pattern focus stays on the input, so blur() during an Escape keypress is ignored.
    const isEscapeInFlight = (): boolean =>
      isUserGestureInFlight() && lastUserGesture instanceof KeyboardEvent && lastUserGesture.key === 'Escape';
    let blurGuardedInput: HTMLInputElement | null = null;
    const releaseBlurGuard = (): void => {
      if (blurGuardedInput) {
        Reflect.deleteProperty(blurGuardedInput, 'blur');
        blurGuardedInput = null;
      }
    };
    const applyBlurGuard = (input: HTMLInputElement): void => {
      if (blurGuardedInput === input) {
        return;
      }
      releaseBlurGuard();
      const nativeBlur = HTMLElement.prototype.blur;
      input.blur = function guardedBlur(this: HTMLInputElement): void {
        if (document.activeElement !== this || isEscapeInFlight()) {
          return;
        }
        nativeBlur.call(this);
      };
      blurGuardedInput = input;
    };

    // Restores focus when the plugin replaces the input mid-query and focus falls to <body>.
    const restoreUnexpectedInputFocus = (event: FocusEvent): void => {
      if (!currentInput || event.target !== currentInput || event.relatedTarget || isUserGestureInFlight()) {
        return;
      }
      const query = currentInput.value.trim();
      queueMicrotask(() => {
        const replacement = getSearchInput();
        if (query && replacement && document.activeElement === document.body) {
          HTMLElement.prototype.focus.call(replacement);
        }
      });
    };
    document.addEventListener('focusout', restoreUnexpectedInputFocus, true);

    // Rendered elements matching the selector are only candidates: hidden ones
    // (for example the back-to-top button) silently ignore focus().
    const collectSequentialFocusCandidates = (fromElement: HTMLElement, backwards: boolean): HTMLElement[] => {
      const all = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((element) => element.getClientRects().length > 0)
        .filter((element) => element.getAttribute('tabindex') !== '-1');
      const index = all.indexOf(fromElement);
      if (index === -1) {
        return [];
      }
      const step = backwards ? -1 : 1;
      const candidates: HTMLElement[] = [];
      for (let cursor = index + step; cursor >= 0 && cursor < all.length; cursor += step) {
        const candidate = all[cursor];
        if (typeof candidate.focus === 'function') {
          candidates.push(candidate);
        }
      }
      return candidates;
    };

    // Returns the element that actually received focus, or null when none did.
    const moveFocusSequentially = (fromElement: HTMLElement, backwards: boolean): HTMLElement | null => {
      for (const candidate of collectSequentialFocusCandidates(fromElement, backwards)) {
        candidate.focus();
        if (document.activeElement === candidate) {
          return candidate;
        }
      }
      return null;
    };

    const clearFooterHighlight = (footerLink: HTMLAnchorElement | null): void => {
      if (!footerLink) {
        return;
      }
      footerLink.classList.remove(FOOTER_ACTIVE_CLASS);
      if (footerActiveClass) {
        footerLink.classList.remove(footerActiveClass);
      }
    };

    // Exactly one option carries aria-selected="true": the active descendant.
    const setActiveOption = (input: HTMLInputElement, option: HTMLElement, listboxNode: HTMLElement | null): void => {
      const listbox = listboxNode ?? getListbox();
      const footerLink = getFooterLink(listbox);
      const candidates = [...getResultOptions(listbox), ...(footerLink ? [footerLink] : [])];
      for (const candidate of candidates) {
        candidate.setAttribute('aria-selected', candidate === option ? 'true' : 'false');
      }
      if (option.id) {
        input.setAttribute('aria-activedescendant', option.id);
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    };

    const clearActiveOption = (input: HTMLInputElement, listboxNode: HTMLElement | null): void => {
      const listbox = listboxNode ?? getListbox();
      for (const candidate of getResultOptions(listbox)) {
        candidate.setAttribute('aria-selected', 'false');
      }
      getFooterLink(listbox)?.setAttribute('aria-selected', 'false');
      input.removeAttribute('aria-activedescendant');
    };

    const handleInputKeyDown = (event: KeyboardEvent): void => {
      const input = getSearchInput();
      const listbox = getListbox();
      const footerLink = getFooterLink(listbox);
      if (!input) {
        return;
      }

      // The plugin cancels Tab (a keyboard trap) and its synchronous teardown
      // loses the browser's own move, so focus is moved here and the default is
      // cancelled only once another element has accepted focus.
      if (event.key === 'Tab') {
        event.stopImmediatePropagation();
        clearFooterHighlight(footerLink);
        input.removeAttribute('aria-activedescendant');
        const origin = document.activeElement instanceof HTMLElement ? document.activeElement : input;
        if (moveFocusSequentially(origin, event.shiftKey)) {
          event.preventDefault();
        }
        return;
      }

      // Handled before the footer gate: zero-result queries render no footer.
      if (event.key === 'Escape') {
        clearFooterHighlight(footerLink);
        clearActiveOption(input, listbox);
        return;
      }

      if (!listbox || !footerLink) {
        return;
      }

      const options = getResultOptions(listbox);
      const lastOption = options[options.length - 1];
      const activeDescendantId = input.getAttribute('aria-activedescendant');
      const isOnFooter = activeDescendantId === footerLink.id;
      const isOnLastOption = Boolean(lastOption) && activeDescendantId === lastOption.id;

      // Last option -> footer, instead of the plugin wrapping to the first option.
      if ((event.key === 'ArrowDown' || event.key === 'End') && lastOption && isOnLastOption) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const { holder, cls } = findCursor(listbox);
        if (holder && cls) {
          footerActiveClass = cls;
          holder.classList.remove(cls);
        }
        footerLink.classList.add(FOOTER_ACTIVE_CLASS);
        setActiveOption(input, footerLink, listbox);
        footerLink.scrollIntoView({ block: 'nearest' });
        return;
      }

      // Footer -> last option; the plugin's cursor still points at the last option.
      if (event.key === 'ArrowUp' && isOnFooter && lastOption) {
        event.preventDefault();
        event.stopImmediatePropagation();
        clearFooterHighlight(footerLink);
        if (footerActiveClass) {
          lastOption.classList.add(footerActiveClass);
        }
        setActiveOption(input, lastOption, listbox);
        lastOption.scrollIntoView({ block: 'nearest' });
        return;
      }

      // Footer -> first option: the plugin advances from the last option.
      if (event.key === 'ArrowDown' && isOnFooter) {
        clearFooterHighlight(footerLink);
        return;
      }

      if (event.key === 'Enter' && isOnFooter) {
        event.preventDefault();
        event.stopImmediatePropagation();
        footerLink.click();
      }
    };

    const sync = (): void => {
      const input = getSearchInput();
      if (input && input !== currentInput) {
        if (currentInput) {
          currentInput.removeEventListener('keydown', handleInputKeyDown, true);
          currentInput.removeEventListener('input', noteUserInput);
        }
        currentInput = input;
        currentInput.addEventListener('keydown', handleInputKeyDown, { capture: true });
        currentInput.addEventListener('input', noteUserInput);
        applyRefocusGuard(currentInput);
        applyBlurGuard(currentInput);
      }

      if (input) {
        const owns = input.getAttribute('aria-owns');
        if (owns) {
          if (input.getAttribute('aria-controls') !== owns) {
            input.setAttribute('aria-controls', owns);
          }
        } else if (input.hasAttribute('aria-controls')) {
          input.removeAttribute('aria-controls');
        }
      }

      const listbox = getListbox();
      const footerLink = getFooterLink(listbox);
      const query = input ? input.value.trim() : '';
      // The plugin hides rather than removes the popup on Escape.
      const listboxVisible = listbox !== null && listbox.getClientRects().length > 0;
      const isOpen = listboxVisible && query.length > 0;

      if (input) {
        // role="combobox" is claimed only after the plugin attaches (it adds
        // aria-autocomplete), so the input keeps native searchbox semantics until then.
        if (input.hasAttribute('aria-autocomplete')) {
          if (input.getAttribute('role') !== 'combobox') {
            input.setAttribute('role', 'combobox');
          }
          const nextExpanded = isOpen ? 'true' : 'false';
          if (input.getAttribute('aria-expanded') !== nextExpanded) {
            input.setAttribute('aria-expanded', nextExpanded);
          }
        } else {
          if (input.hasAttribute('role')) {
            input.removeAttribute('role');
          }
          if (input.hasAttribute('aria-expanded')) {
            input.removeAttribute('aria-expanded');
          }
        }

        if (!isOpen && input.hasAttribute('aria-activedescendant')) {
          clearActiveOption(input, listbox);
        }

        if (footerLink) {
          if (footerLink.getAttribute('role') !== 'option') {
            footerLink.setAttribute('role', 'option');
          }
          if (footerLink.getAttribute('tabindex') !== '-1') {
            footerLink.setAttribute('tabindex', '-1');
          }
          if (!footerLink.id) {
            footerLink.id = FOOTER_LINK_ID;
          }
        }

        const resultOptions = getResultOptions(listbox);
        const totalOptions = resultOptions.length + (footerLink ? 1 : 0);
        resultOptions.forEach((option, index) => {
          option.setAttribute('aria-posinset', String(index + 1));
          option.setAttribute('aria-setsize', String(totalOptions));
        });
        if (footerLink) {
          footerLink.setAttribute('aria-posinset', String(totalOptions));
          footerLink.setAttribute('aria-setsize', String(totalOptions));
        }

        // The plugin's clear button has a camelCase CSS-module class (searchClearButton_xxxx); the `i` flag matches it.
        const clearButton = root.querySelector('button[type="reset"], button[class*="clear" i]');
        if (clearButton && clearButton.getAttribute('aria-label') !== 'Clear search') {
          clearButton.setAttribute('aria-label', 'Clear search');
        }
        if (clearButton) {
          replaceClearGlyph(clearButton);
        }

        const currentDescribedBy = input.getAttribute('aria-describedby');
        const describedByIds = currentDescribedBy ? currentDescribedBy.split(/\s+/) : [];
        if (!describedByIds.includes(descriptionId)) {
          input.setAttribute('aria-describedby', [...describedByIds, descriptionId].join(' ').trim());
        }

        if (input.hasAttribute('aria-labelledby')) {
          input.removeAttribute('aria-labelledby');
        }
        if (input.getAttribute('aria-label') !== 'Search') {
          input.setAttribute('aria-label', 'Search');
        }
      }

      const resultCount = getResultOptions(listbox).length;

      if (!query || !isOpen) {
        clearStatusMessage();
        lastQuery = query;
        lastResultCount = resultCount;
        lastOpenState = isOpen;
        return;
      }

      if (query !== lastQuery || resultCount !== lastResultCount || isOpen !== lastOpenState) {
        announceResultCount(resultCount, query);
      }

      lastQuery = query;
      lastResultCount = resultCount;
      lastOpenState = isOpen;
    };

    // The observer is disconnected while sync() applies its own mutations so they
    // cannot re-trigger it in an unbounded loop.
    const observerConfig: MutationObserverInit = { subtree: true, childList: true, attributes: true };
    const observer = new MutationObserver(() => {
      runSync();
    });
    const runSync = (): void => {
      observer.disconnect();
      try {
        sync();
      } finally {
        observer.observe(root, observerConfig);
      }
    };

    runSync();

    return () => {
      if (currentInput) {
        currentInput.removeEventListener('keydown', handleInputKeyDown, true);
        currentInput.removeEventListener('input', noteUserInput);
      }
      releaseRefocusGuard();
      releaseBlurGuard();
      document.removeEventListener('focusout', restoreUnexpectedInputFocus, true);
      document.removeEventListener('keydown', rememberUserGesture, true);
      document.removeEventListener('pointerdown', rememberUserGesture, true);
      observer.disconnect();
      clearStatusMessage();
    };
  }, [descriptionId]);

  return (
    <>
      <div id={descriptionId} className="ea-sr-only">
        {shortcutDescription}
      </div>
      <div ref={statusRef} className="ea-sr-only" role="status" aria-live="polite" aria-atomic="true" />
      <SearchBar {...props} />
    </>
  );
}
