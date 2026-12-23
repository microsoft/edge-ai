// Derived from @easyops-cn/docusaurus-search-local/dist/client/client/theme/SearchPage 0.55.3, copyright its authors, MIT license.
import React, { useEffect } from 'react';
import { SkipToContentFallbackId } from '@docusaurus/theme-common';
import SearchPage from '@theme-original/SearchPage';

type Props = Record<string, unknown>;

const STATUS_ID = 'search-results-status';
const SYNC_DEBOUNCE_MS = 150;
const ANNOUNCE_WRITE_MS = 60;
const ZERO_RESULT_CONFIRM_MS = 1500;

export function getDocumentsFoundMessage(count: number): string {
  return count === 0 ? 'No documents found' : `${count} document${count === 1 ? '' : 's'} found`;
}

/**
 * Returns the main landmark that hosts the status region: a real <main> when one
 * exists, otherwise the layout's skip-to-content target, which the Layout swizzle
 * exposes as role="main" on the search route.
 */
export function getStatusHost(doc: Document = document): HTMLElement | null {
  return doc.querySelector('main') ?? doc.getElementById(SkipToContentFallbackId);
}

export function createStatusNode(doc: Document = document): HTMLDivElement {
  const node = doc.createElement('div');
  node.id = STATUS_ID;
  node.className = 'ea-sr-only';
  node.setAttribute('role', 'status');
  node.setAttribute('aria-live', 'polite');
  node.setAttribute('aria-atomic', 'true');
  return node;
}

const getSearchInput = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('input[name="q"]');

/**
 * Announces the search page's result count in a polite status region inside the
 * main landmark, and removes the plugin's autofocus so the skip link stays the
 * first Tab stop.
 */
export default function SearchPageWrapper(props: Props): React.ReactElement {
  useEffect(() => {
    // Autofocus moves the sequential focus start point past the skip link (WCAG 2.4.1).
    const searchField = getSearchInput();
    if (!searchField?.hasAttribute('autofocus')) {
      return;
    }
    searchField.removeAttribute('autofocus');
    if (document.activeElement === searchField) {
      // blur() alone leaves the sequential focus start point on the field; focusing
      // <body> resets it to the start of the document.
      searchField.blur();
      document.body.setAttribute('tabindex', '-1');
      document.body.focus();
      document.body.removeAttribute('tabindex');
    }
  }, []);

  useEffect(() => {
    // The plugin page renders its own layout, so the status node is appended to
    // that layout's main landmark; each instance owns and removes its own node.
    const statusHost = getStatusHost();
    if (!statusHost) {
      return undefined;
    }
    const statusNode = createStatusNode();
    statusHost.appendChild(statusNode);

    // Separate timers so the results observer cannot keep cancelling a pending announcement.
    let syncTimer: number | undefined;
    let announceTimer: number | undefined;
    let zeroConfirmTimer: number | undefined;
    let lastMessage: string | null = null;

    // Scoped to the main landmark so unrelated articles cannot inflate the count.
    const getResultsRoot = (): Element => document.querySelector('main, [role="main"]') ?? document.body;
    const getResultCount = (): number => getResultsRoot().querySelectorAll('article').length;

    // The plugin renders its summary paragraph only once a query has resolved,
    // for both found and not-found outcomes.
    const getResultSummary = (): Element | null => {
      const container = getSearchInput()?.closest('.container') ?? null;
      return container ? container.querySelector(':scope > p') : null;
    };

    const announce = (message: string): void => {
      if (message === lastMessage) {
        return;
      }
      lastMessage = message;
      window.clearTimeout(announceTimer);
      announceTimer = window.setTimeout(() => {
        statusNode.textContent = message;
      }, ANNOUNCE_WRITE_MS);
    };

    const syncStatus = (): void => {
      const query = getSearchInput()?.value.trim() ?? '';
      if (!query) {
        window.clearTimeout(announceTimer);
        window.clearTimeout(zeroConfirmTimer);
        statusNode.textContent = '';
        lastMessage = null;
        return;
      }
      const count = getResultCount();
      if (count > 0) {
        window.clearTimeout(zeroConfirmTimer);
        announce(getDocumentsFoundMessage(count));
        return;
      }

      // A zero count is announced only after a quiet period, with the query
      // unchanged, and once the plugin has rendered its resolved summary; the
      // plugin keeps the previous query's summary until the query empties.
      window.clearTimeout(zeroConfirmTimer);
      zeroConfirmTimer = window.setTimeout(() => {
        const currentQuery = getSearchInput()?.value.trim() ?? '';
        if (currentQuery !== query || getResultCount() !== 0 || !getResultSummary()) {
          return;
        }
        announce(getDocumentsFoundMessage(0));
      }, ZERO_RESULT_CONFIRM_MS);
    };

    const scheduleSync = (): void => {
      window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(syncStatus, SYNC_DEBOUNCE_MS);
    };

    const input = getSearchInput();
    input?.addEventListener('input', scheduleSync);

    // Observes the whole body because the results container is replaced during
    // rendering, ignoring this component's own status writes.
    const observer = new MutationObserver((records) => {
      const relevant = records.some((record) => record.target !== statusNode && !statusNode.contains(record.target));
      if (relevant) {
        scheduleSync();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    scheduleSync();

    return () => {
      input?.removeEventListener('input', scheduleSync);
      observer.disconnect();
      window.clearTimeout(syncTimer);
      window.clearTimeout(announceTimer);
      window.clearTimeout(zeroConfirmTimer);
      statusNode.remove();
    };
  }, []);

  return <SearchPage {...props} />;
}
