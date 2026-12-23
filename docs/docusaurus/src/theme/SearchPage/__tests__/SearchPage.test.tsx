import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import SearchPageWrapper, { createStatusNode, getDocumentsFoundMessage, getStatusHost } from '../index';

expect.extend(toHaveNoViolations);

const FALLBACK_ID = '__docusaurus_skipToContent_fallback';

type MockPageProps = {
  landmark?: 'main' | 'fallback' | 'none';
  query?: string;
  results?: string[];
  summary?: string;
  autofocus?: 'focus' | 'attribute';
};

jest.mock(
  '@docusaurus/theme-common',
  () => ({ SkipToContentFallbackId: '__docusaurus_skipToContent_fallback' }),
  { virtual: true },
);

jest.mock(
  '@theme-original/SearchPage',
  () => ({
    __esModule: true,
    default: ({ landmark = 'main', query = '', results = [], summary, autofocus }: MockPageProps) => {
      const page = (
        <div className="container">
          <h1>Search the documentation</h1>
          <input
            name="q"
            type="search"
            aria-label="Search"
            defaultValue={query}
            ref={(node) => {
              if (node && autofocus && !node.dataset.mounted) {
                node.dataset.mounted = 'true';
                node.setAttribute('autofocus', '');
                if (autofocus === 'focus') {
                  node.focus();
                }
              }
            }}
          />
          {summary ? <p>{summary}</p> : null}
          <div>
            {results.map((title) => (
              <article key={title}>
                <h2>{title}</h2>
              </article>
            ))}
          </div>
        </div>
      );
      if (landmark === 'main') {
        return <main>{page}</main>;
      }
      if (landmark === 'fallback') {
        return (
          <div id="__docusaurus_skipToContent_fallback" role="main">
            {page}
          </div>
        );
      }
      return page;
    },
  }),
  { virtual: true },
);

const SYNC_AND_WRITE_MS = 150 + 60;
const ZERO_CONFIRM_MS = 1500;

function advance(ms: number): void {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

const status = (): HTMLElement => screen.getByRole('status');

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('helpers', () => {
  it.each([
    [0, 'No documents found'],
    [1, '1 document found'],
    [3, '3 documents found'],
  ])('getDocumentsFoundMessage(%p) -> %p', (count, expected) => {
    expect(getDocumentsFoundMessage(count)).toBe(expected);
  });

  it('getStatusHost prefers a main element, then the skip-link target, else null', () => {
    const doc = document.implementation.createHTMLDocument('search');
    expect(getStatusHost(doc)).toBeNull();

    const fallback = doc.createElement('div');
    fallback.id = FALLBACK_ID;
    doc.body.appendChild(fallback);
    expect(getStatusHost(doc)).toBe(fallback);

    const main = doc.createElement('main');
    doc.body.appendChild(main);
    expect(getStatusHost(doc)).toBe(main);
  });

  it('getStatusHost defaults to the current document', () => {
    render(<SearchPageWrapper />);
    expect(getStatusHost()).toBe(screen.getByRole('main'));
  });

  it('createStatusNode builds a polite, atomic, visually hidden status region', () => {
    const node = createStatusNode();
    expect(node.tagName).toBe('DIV');
    expect(node.id).toBe('search-results-status');
    expect(node).toHaveClass('ea-sr-only');
    expect(node).toHaveAttribute('role', 'status');
    expect(node).toHaveAttribute('aria-live', 'polite');
    expect(node).toHaveAttribute('aria-atomic', 'true');
    expect(createStatusNode(document.implementation.createHTMLDocument('x')).ownerDocument).not.toBe(document);
  });
});

describe('SearchPageWrapper', () => {
  it('places the status region inside the main element', () => {
    render(<SearchPageWrapper />);
    expect(within(screen.getByRole('main')).getByRole('status')).toHaveAttribute('id', 'search-results-status');
  });

  it('places the status region inside the promoted skip-link target when there is no main element', () => {
    render(<SearchPageWrapper landmark="fallback" />);
    const main = screen.getByRole('main');
    expect(main.id).toBe(FALLBACK_ID);
    expect(within(main).getByRole('status')).toBeInTheDocument();
  });

  it('adds no status region without a main landmark', () => {
    render(<SearchPageWrapper landmark="none" />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('removes its status region on unmount', () => {
    const view = render(<SearchPageWrapper />);
    view.unmount();
    expect(document.getElementById('search-results-status')).toBeNull();
  });

  it('removes autofocus and returns the focus start point to the document', () => {
    render(<SearchPageWrapper autofocus="focus" />);
    const input = screen.getByRole('searchbox');
    expect(input).not.toHaveAttribute('autofocus');
    expect(input).not.toHaveFocus();
    expect(document.body).not.toHaveAttribute('tabindex');
  });

  it('removes autofocus without moving focus when the field is not focused', () => {
    render(
      <>
        <button type="button">Elsewhere</button>
        <SearchPageWrapper autofocus="attribute" />
      </>,
    );
    const input = screen.getByRole('searchbox');
    expect(input).not.toHaveAttribute('autofocus');
    expect(input).not.toHaveFocus();
  });

  it('announces the number of documents found for a query', () => {
    render(<SearchPageWrapper query="edge" results={['One', 'Two']} />);
    expect(status()).toBeEmptyDOMElement();

    advance(SYNC_AND_WRITE_MS);

    expect(status()).toHaveTextContent('2 documents found');
  });

  it('announces zero results only after the quiet period and once the summary renders', () => {
    render(<SearchPageWrapper query="nothing" summary='No documents were found for "nothing"' />);

    advance(SYNC_AND_WRITE_MS);
    expect(status()).toBeEmptyDOMElement();

    advance(ZERO_CONFIRM_MS);
    expect(status()).toHaveTextContent('No documents found');
  });

  it('does not announce zero results before the plugin renders its summary', () => {
    render(<SearchPageWrapper query="pending" />);
    advance(SYNC_AND_WRITE_MS + ZERO_CONFIRM_MS + 100);
    expect(status()).toBeEmptyDOMElement();
  });

  it('does not announce zero results when the query changed during the quiet period', () => {
    render(<SearchPageWrapper query="first" summary="No documents were found" />);
    advance(150);
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    input.value = 'second';
    advance(ZERO_CONFIRM_MS + 60);
    expect(status()).toBeEmptyDOMElement();
  });

  it('updates the announcement as results change and clears it when the query empties', () => {
    const view = render(<SearchPageWrapper query="edge" results={['One']} />);
    advance(SYNC_AND_WRITE_MS);
    expect(status()).toHaveTextContent('1 document found');

    view.rerender(<SearchPageWrapper query="edge" results={['One', 'Two', 'Three']} />);
    advance(SYNC_AND_WRITE_MS);
    expect(status()).toHaveTextContent('3 documents found');

    const input = screen.getByRole('searchbox') as HTMLInputElement;
    input.value = '';
    fireEvent.input(input);
    advance(SYNC_AND_WRITE_MS);
    expect(status()).toBeEmptyDOMElement();
  });

  it('does not rewrite an unchanged announcement', () => {
    const view = render(<SearchPageWrapper query="edge" results={['One']} />);
    advance(SYNC_AND_WRITE_MS);
    status().textContent = 'manually changed';

    view.rerender(<SearchPageWrapper query="edge" results={['One']} summary="1 document" />);
    advance(SYNC_AND_WRITE_MS);

    expect(status()).toHaveTextContent('manually changed');
  });

  it('cancels a pending zero-result announcement when results arrive', () => {
    const view = render(<SearchPageWrapper query="edge" summary="Searching" />);
    advance(150);

    view.rerender(<SearchPageWrapper query="edge" results={['One']} summary="Searching" />);
    advance(SYNC_AND_WRITE_MS + ZERO_CONFIRM_MS);

    expect(status()).toHaveTextContent('1 document found');
  });

  it('counts only articles inside the main landmark', () => {
    render(
      <>
        <article>
          <h2>Outside</h2>
        </article>
        <SearchPageWrapper query="edge" results={['Inside']} />
      </>,
    );
    advance(SYNC_AND_WRITE_MS);
    expect(status()).toHaveTextContent('1 document found');
  });

  it('has no accessibility violations after announcing results', async () => {
    const { container } = render(<SearchPageWrapper query="edge" results={['One', 'Two']} />);
    advance(SYNC_AND_WRITE_MS);
    jest.useRealTimers();
    expect(await axe(container)).toHaveNoViolations();
  });
});
