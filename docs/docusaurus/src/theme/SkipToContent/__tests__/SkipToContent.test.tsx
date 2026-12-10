import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import SkipToContent, { focusSkipTarget, getSkipTarget } from '../index';

expect.extend(toHaveNoViolations);

const FALLBACK_ID = '__docusaurus_skipToContent_fallback';

jest.mock(
  '@docusaurus/Translate',
  () => ({ translate: ({ message }: { message: string }) => message }),
  { virtual: true },
);
jest.mock(
  '@docusaurus/theme-common',
  () => ({ SkipToContentFallbackId: '__docusaurus_skipToContent_fallback' }),
  { virtual: true },
);

function renderPage(content: React.ReactNode) {
  return render(
    <>
      <SkipToContent />
      <header>
        <a href="/">Home</a>
      </header>
      <div id={FALLBACK_ID}>{content}</div>
    </>,
  );
}

const skipLink = (): HTMLElement => screen.getByRole('link', { name: 'Skip to main content' });

describe('getSkipTarget', () => {
  it('prefers a main element, then a role=main element, then the fallback target', () => {
    const doc = document.implementation.createHTMLDocument('skip');
    expect(getSkipTarget(doc)).toBeNull();

    const fallback = doc.createElement('div');
    fallback.id = FALLBACK_ID;
    doc.body.appendChild(fallback);
    expect(getSkipTarget(doc)).toBe(fallback);

    fallback.setAttribute('role', 'main');
    expect(getSkipTarget(doc)).toBe(fallback);

    const main = doc.createElement('main');
    doc.body.prepend(main);
    expect(getSkipTarget(doc)).toBe(main);
  });

  it('defaults to the current document', () => {
    renderPage(<main>Content</main>);
    expect(getSkipTarget()).toBe(screen.getByRole('main'));
  });
});

describe('focusSkipTarget', () => {
  it('adds tabindex=-1 and focuses the target', () => {
    renderPage(<main>Content</main>);
    const main = screen.getByRole('main');
    focusSkipTarget(main);
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(main).toHaveFocus();
  });

  it('keeps an existing tabindex', () => {
    renderPage(<main>Content</main>);
    const main = screen.getByRole('main');
    main.setAttribute('tabindex', '0');
    focusSkipTarget(main);
    expect(main).toHaveAttribute('tabindex', '0');
    expect(main).toHaveFocus();
  });
});

describe('SkipToContent', () => {
  it('renders a skip link to the fallback target inside a named region', () => {
    renderPage(<main>Content</main>);
    const region = screen.getByRole('region', { name: 'Skip to main content' });
    expect(region).toContainElement(skipLink());
    expect(skipLink()).toHaveAttribute('href', `#${FALLBACK_ID}`);
    expect(skipLink()).toHaveClass('skipToContent');
  });

  it('moves focus to the main landmark and keeps it there', () => {
    renderPage(
      <main>
        <h1>Page</h1>
      </main>,
    );

    const notCancelled = fireEvent.click(skipLink());

    expect(notCancelled).toBe(false);
    const main = screen.getByRole('main');
    expect(main).toHaveFocus();
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('focuses the fallback target when the page has no main landmark', () => {
    renderPage(<h1>Search</h1>);

    fireEvent.click(skipLink());

    expect(document.getElementById(FALLBACK_ID)).toHaveFocus();
  });

  it('falls back to native anchor navigation when there is no target', () => {
    render(<SkipToContent />);
    expect(fireEvent.click(skipLink())).toBe(true);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderPage(
      <main>
        <h1>Page</h1>
      </main>,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
