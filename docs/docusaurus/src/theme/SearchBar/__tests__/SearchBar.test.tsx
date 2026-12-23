import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import SearchBarWrapper, {
  getResultCountMessage,
  getShortcutDescription,
  isApplePlatform,
  replaceClearGlyph,
} from '../index';

expect.extend(toHaveNoViolations);

let mockRenderPlugin = true;

jest.mock(
  '@theme-original/SearchBar',
  () => ({
    __esModule: true,
    default: () =>
      mockRenderPlugin ? (
        <div className="navbar__search">
          <input
            className="navbar__search-input"
            type="search"
            placeholder="Search"
            aria-labelledby="missing-label"
          />
          <button type="reset" className="searchClearButton_abc">
            ×
          </button>
        </div>
      ) : (
        <div className="unrelated" />
      ),
  }),
  { virtual: true },
);

const WAIT = { timeout: 3000 };

const getInput = (): HTMLInputElement =>
  document.querySelector('input.navbar__search-input') as HTMLInputElement;
const getStatus = (): HTMLElement => screen.getByRole('status');
const nativeFocus = (element: HTMLElement): void => {
  act(() => {
    HTMLElement.prototype.focus.call(element);
  });
};

function renderSearchBar() {
  return render(
    <div>
      <button type="button">Before</button>
      <SearchBarWrapper />
      <button type="button">After</button>
    </div>,
  );
}

interface Listbox {
  input: HTMLInputElement;
  listbox: HTMLElement;
  options: HTMLElement[];
  footerLink: HTMLAnchorElement | null;
}

function openListbox({ query = 'edge', count = 2, footer = true } = {}): Listbox {
  const input = getInput();
  const root = input.closest('.navbar__search') as HTMLElement;
  const listbox = document.createElement('div');
  listbox.setAttribute('role', 'listbox');
  listbox.id = 'search-listbox';
  const options: HTMLElement[] = [];
  for (let index = 1; index <= count; index += 1) {
    const option = document.createElement('div');
    option.setAttribute('role', 'option');
    option.id = `search-option-${index}`;
    option.className = 'suggestion_x';
    option.textContent = `Result ${index}`;
    listbox.appendChild(option);
    options.push(option);
  }
  let footerLink: HTMLAnchorElement | null = null;
  if (footer) {
    const footerNode = document.createElement('div');
    footerNode.className = 'hitFooter_abc';
    footerLink = document.createElement('a');
    footerLink.href = `/search?q=${query}`;
    footerLink.textContent = 'See all results';
    footerNode.appendChild(footerLink);
    listbox.appendChild(footerNode);
  }
  act(() => {
    input.value = query;
    root.appendChild(listbox);
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-owns', 'search-listbox');
  });
  return { input, listbox, options, footerLink };
}

afterEach(() => {
  mockRenderPlugin = true;
});

describe('helpers', () => {
  it.each([
    [{ userAgentData: { platform: 'macOS' } }, true],
    [{ userAgentData: { platform: 'Windows' }, platform: 'MacIntel' }, false],
    [{ platform: 'MacIntel' }, true],
    [{ platform: 'iPhone' }, true],
    [{ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)' }, true],
    [{ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }, false],
    [{ userAgentData: { platform: '' }, platform: 'Linux x86_64' }, false],
    [{}, false],
  ])('isApplePlatform(%p) -> %p', (nav, expected) => {
    expect(isApplePlatform(nav)).toBe(expected);
  });

  it('isApplePlatform reads the global navigator by default', () => {
    expect(typeof isApplePlatform()).toBe('boolean');
  });

  it('describes the shortcut with the platform modifier key', () => {
    expect(getShortcutDescription(false)).toBe('Keyboard shortcut: Control plus K');
    expect(getShortcutDescription(true)).toBe('Keyboard shortcut: Command plus K');
  });

  it.each([
    [0, 'iot', 'No results for "iot". Try a broader term or browse the documentation.'],
    [1, 'iot', '1 result'],
    [5, 'iot', '5 results'],
  ])('getResultCountMessage(%p, %p)', (count, query, expected) => {
    expect(getResultCountMessage(count, query)).toBe(expected);
  });
});

describe('SearchBarWrapper', () => {
  describe('shortcut description', () => {
    it('describes the input with the Control shortcut by default', () => {
      renderSearchBar();
      const input = screen.getByRole('searchbox', { name: 'Search' });
      expect(input).toHaveAccessibleDescription('Keyboard shortcut: Control plus K');
      expect(screen.getByText('Keyboard shortcut: Control plus K')).toHaveClass('ea-sr-only');
    });

    it('uses the Command shortcut on Apple platforms', () => {
      Object.defineProperty(window.navigator, 'userAgentData', {
        configurable: true,
        value: { platform: 'macOS' },
      });
      try {
        renderSearchBar();
        expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveAccessibleDescription(
          'Keyboard shortcut: Command plus K',
        );
      } finally {
        Reflect.deleteProperty(window.navigator, 'userAgentData');
      }
    });

    it('keeps existing descriptions on the input', async () => {
      renderSearchBar();
      const input = getInput();
      const descriptionId = (input.getAttribute('aria-describedby') as string).trim();

      act(() => {
        input.setAttribute('aria-describedby', 'other-hint');
      });

      await waitFor(() =>
        expect(input.getAttribute('aria-describedby')).toBe(`other-hint ${descriptionId}`),
      );
    });
  });

  describe('input semantics', () => {
    it('names the input and clear button and drops the plugin label reference', () => {
      renderSearchBar();
      const input = getInput();
      expect(input).toHaveAttribute('aria-label', 'Search');
      expect(input).not.toHaveAttribute('aria-labelledby');
      expect(input).not.toHaveAttribute('role');
      expect(input).not.toHaveAttribute('aria-expanded');
      expect(screen.getByRole('button', { name: 'Clear search' })).toHaveAttribute('type', 'reset');
    });

    it('replaces the clear button glyph with a decorative icon so the aria-label is its only label', () => {
      renderSearchBar();
      const clear = screen.getByRole('button', { name: 'Clear search' });
      expect(clear.textContent).toBe('');
      const icon = clear.querySelector('svg');
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(icon).toHaveAttribute('focusable', 'false');

      replaceClearGlyph(clear);
      expect(clear.querySelectorAll('svg')).toHaveLength(1);
    });

    it('renders a polite atomic status region before the plugin root', () => {
      renderSearchBar();
      const status = getStatus();
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status).toHaveAttribute('aria-atomic', 'true');
      expect(status.nextElementSibling).toHaveClass('navbar__search');
    });

    it('claims the combobox role once the plugin attaches and mirrors aria-owns onto aria-controls', async () => {
      renderSearchBar();
      const input = getInput();

      act(() => {
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-owns', 'search-listbox');
      });

      await waitFor(() => expect(input).toHaveAttribute('role', 'combobox'));
      expect(input).toHaveAttribute('aria-controls', 'search-listbox');
      expect(input).toHaveAttribute('aria-expanded', 'false');

      act(() => {
        input.removeAttribute('aria-owns');
      });
      await waitFor(() => expect(input).not.toHaveAttribute('aria-controls'));

      act(() => {
        input.removeAttribute('aria-autocomplete');
      });
      await waitFor(() => expect(input).not.toHaveAttribute('role'));
      expect(input).not.toHaveAttribute('aria-expanded');
    });

    it('marks an open listbox expanded and makes the footer link an option in the set', async () => {
      renderSearchBar();
      const { input, options, footerLink } = openListbox();

      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'), WAIT);
      expect(screen.getByRole('combobox', { name: 'Search' })).toBe(input);
      const footer = footerLink as HTMLAnchorElement;
      expect(footer).toHaveAttribute('role', 'option');
      expect(footer).toHaveAttribute('tabindex', '-1');
      expect(footer.id).toBe('search-footer-link');
      expect(options.map((option) => option.getAttribute('aria-posinset'))).toEqual(['1', '2']);
      expect(options.map((option) => option.getAttribute('aria-setsize'))).toEqual(['3', '3']);
      expect(footer).toHaveAttribute('aria-posinset', '3');
      expect(footer).toHaveAttribute('aria-setsize', '3');
    });

    it('marks a hidden listbox collapsed and clears the active option', async () => {
      renderSearchBar();
      const { input, listbox, options } = openListbox();
      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'), WAIT);

      jest.spyOn(listbox, 'getClientRects').mockReturnValue([] as unknown as DOMRectList);
      act(() => {
        options[0].setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', options[0].id);
      });

      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'false'));
      expect(input).not.toHaveAttribute('aria-activedescendant');
      expect(options[0]).toHaveAttribute('aria-selected', 'false');
    });

    it('keeps an existing footer link id', async () => {
      renderSearchBar();
      const input = getInput();
      const root = input.closest('.navbar__search') as HTMLElement;
      act(() => {
        root.insertAdjacentHTML(
          'beforeend',
          '<div role="listbox" id="lb"><div class="hitFooter_x"><a id="custom-footer" href="/search">See all results</a></div></div>',
        );
        input.value = 'edge';
        input.setAttribute('aria-autocomplete', 'list');
      });
      await waitFor(() => expect(document.getElementById('custom-footer')).toHaveAttribute('role', 'option'));
    });

    it('tracks a replaced input element', async () => {
      renderSearchBar();
      const oldInput = getInput();
      const replacement = document.createElement('input');
      replacement.className = 'navbar__search-input';
      replacement.type = 'search';

      act(() => {
        oldInput.replaceWith(replacement);
      });

      await waitFor(() => expect(replacement).toHaveAttribute('aria-label', 'Search'));
      expect(Object.prototype.hasOwnProperty.call(replacement, 'focus')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(oldInput, 'focus')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(oldInput, 'blur')).toBe(false);
    });

    it('does nothing when the plugin root is missing', () => {
      mockRenderPlugin = false;
      expect(() => renderSearchBar()).not.toThrow();
      expect(getStatus()).toBeEmptyDOMElement();
    });
  });

  describe('result announcements', () => {
    it('announces the result count after the quiet period', async () => {
      renderSearchBar();
      const { input } = openListbox();
      fireEvent.input(input);

      await waitFor(() => expect(getStatus()).toHaveTextContent('2 results'), WAIT);
    });

    it('announces zero results with a hint', async () => {
      renderSearchBar();
      openListbox({ query: 'zzz', count: 0, footer: false });

      await waitFor(
        () =>
          expect(getStatus()).toHaveTextContent(
            'No results for "zzz". Try a broader term or browse the documentation.',
          ),
        WAIT,
      );
    });

    it('re-announces a changed query and clears the message when the query empties', async () => {
      renderSearchBar();
      const { input, listbox } = openListbox({ count: 1 });
      await waitFor(() => expect(getStatus()).toHaveTextContent('1 result'), WAIT);

      act(() => {
        input.value = 'edge ai';
        listbox.setAttribute('data-query', 'edge ai');
      });
      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'));
      getStatus().textContent = '';
      await waitFor(() => expect(getStatus()).toHaveTextContent('1 result'), WAIT);

      act(() => {
        input.value = '';
        listbox.setAttribute('data-query', '');
      });
      await waitFor(() => expect(getStatus()).toBeEmptyDOMElement());
      expect(input).toHaveAttribute('aria-expanded', 'false');
    });
  });

  describe('listbox keyboard support', () => {
    async function openWithCursorOnLastOption(): Promise<Listbox> {
      renderSearchBar();
      const opened = openListbox();
      await waitFor(() => expect(opened.input).toHaveAttribute('aria-expanded', 'true'), WAIT);
      act(() => {
        opened.options[1].classList.add('cursor_abc');
        opened.input.setAttribute('aria-activedescendant', opened.options[1].id);
      });
      return opened;
    }

    it('moves from the last option to the footer with ArrowDown and back with ArrowUp', async () => {
      const { input, options, footerLink } = await openWithCursorOnLastOption();
      const footer = footerLink as HTMLAnchorElement;

      expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(false);
      expect(input).toHaveAttribute('aria-activedescendant', 'search-footer-link');
      expect(footer).toHaveAttribute('aria-selected', 'true');
      expect(footer).toHaveClass('search-footer-active');
      expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['false', 'false']);
      expect(options[1]).not.toHaveClass('cursor_abc');

      expect(fireEvent.keyDown(input, { key: 'ArrowUp' })).toBe(false);
      expect(input).toHaveAttribute('aria-activedescendant', options[1].id);
      expect(options[1]).toHaveAttribute('aria-selected', 'true');
      expect(options[1]).toHaveClass('cursor_abc');
      expect(footer).toHaveAttribute('aria-selected', 'false');
      expect(footer).not.toHaveClass('search-footer-active');
    });

    it('moves to the footer with End from the last option', async () => {
      const { input } = await openWithCursorOnLastOption();
      expect(fireEvent.keyDown(input, { key: 'End' })).toBe(false);
      expect(input).toHaveAttribute('aria-activedescendant', 'search-footer-link');
    });

    it('lets the plugin wrap from the footer to the first option on ArrowDown', async () => {
      const { input, footerLink } = await openWithCursorOnLastOption();
      fireEvent.keyDown(input, { key: 'ArrowDown' });

      expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(true);
      expect(footerLink).not.toHaveClass('search-footer-active');
      expect(footerLink).not.toHaveClass('cursor_abc');
    });

    it('activates the footer link with Enter', async () => {
      const { input, footerLink } = await openWithCursorOnLastOption();
      const onClick = jest.fn((event: Event) => event.preventDefault());
      (footerLink as HTMLAnchorElement).addEventListener('click', onClick);
      fireEvent.keyDown(input, { key: 'ArrowDown' });

      expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('leaves Enter on a result option to the plugin', async () => {
      const { input } = await openWithCursorOnLastOption();
      expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true);
    });

    it('clears the active option on Escape', async () => {
      const { input, options, footerLink } = await openWithCursorOnLastOption();
      fireEvent.keyDown(input, { key: 'ArrowDown' });

      fireEvent.keyDown(input, { key: 'Escape' });

      expect(input).not.toHaveAttribute('aria-activedescendant');
      expect(footerLink).toHaveAttribute('aria-selected', 'false');
      expect(footerLink).not.toHaveClass('search-footer-active');
      expect(options.every((option) => option.getAttribute('aria-selected') === 'false')).toBe(true);
    });

    it('ignores arrow keys when there is no footer', async () => {
      renderSearchBar();
      const { input } = openListbox({ footer: false });
      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'), WAIT);
      expect(fireEvent.keyDown(input, { key: 'ArrowDown' })).toBe(true);
    });

    it('moves to the footer without a plugin cursor class', async () => {
      renderSearchBar();
      const { input, options } = openListbox();
      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'), WAIT);
      act(() => {
        input.setAttribute('aria-activedescendant', options[1].id);
      });

      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(input).toHaveAttribute('aria-activedescendant', 'search-footer-link');
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      expect(input).toHaveAttribute('aria-activedescendant', options[1].id);
      expect(options[1]).not.toHaveClass('cursor_abc');
    });
  });

  describe('focus management', () => {
    it('moves focus forward and backward on Tab instead of trapping it', async () => {
      renderSearchBar();
      const { input } = openListbox();
      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'), WAIT);
      nativeFocus(input);

      expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(false);
      expect(screen.getByRole('button', { name: 'Clear search' })).toHaveFocus();

      nativeFocus(input);
      expect(fireEvent.keyDown(input, { key: 'Tab', shiftKey: true })).toBe(false);
      expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus();
    });

    it('lets the browser handle Tab when no later element accepts focus', () => {
      render(<SearchBarWrapper />);
      const input = getInput();
      const clear = screen.getByRole('button', { name: 'Clear search' });
      nativeFocus(clear);

      expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(true);
    });

    it('lets the browser handle Tab when the origin is not focusable', () => {
      renderSearchBar();
      const input = getInput();
      const status = getStatus();
      Object.defineProperty(document, 'activeElement', { configurable: true, get: () => status });
      try {
        expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(true);
      } finally {
        Reflect.deleteProperty(document, 'activeElement');
      }
    });

    it('ignores plugin focus() calls while focus is elsewhere, but honours user gestures', () => {
      renderSearchBar();
      const input = getInput();
      const before = screen.getByRole('button', { name: 'Before' });
      nativeFocus(before);

      act(() => {
        input.focus();
      });
      expect(before).toHaveFocus();

      const focusDuringGesture = (): void => input.focus();
      document.addEventListener('keydown', focusDuringGesture);
      try {
        fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
      } finally {
        document.removeEventListener('keydown', focusDuringGesture);
      }
      expect(input).toHaveFocus();

      act(() => {
        input.focus();
      });
      expect(input).toHaveFocus();
    });

    it('ignores plugin blur() calls when the input is not focused', () => {
      renderSearchBar();
      const input = getInput();
      const after = screen.getByRole('button', { name: 'After' });
      nativeFocus(after);

      act(() => {
        input.blur();
      });
      expect(after).toHaveFocus();

      nativeFocus(input);
      act(() => {
        input.blur();
      });
      expect(input).not.toHaveFocus();
    });

    it('keeps focus on the input when the plugin blurs it while closing on Escape', () => {
      renderSearchBar();
      const input = getInput();
      nativeFocus(input);

      const blurOnEscape = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          input.blur();
        }
      };
      input.addEventListener('keydown', blurOnEscape);
      try {
        fireEvent.keyDown(input, { key: 'Escape' });
      } finally {
        input.removeEventListener('keydown', blurOnEscape);
      }
      expect(input).toHaveFocus();

      act(() => {
        input.blur();
      });
      expect(input).not.toHaveFocus();
    });

    it('restores focus to the input when focus unexpectedly falls to the body mid-query', async () => {
      renderSearchBar();
      const input = getInput();
      act(() => {
        input.value = 'edge';
      });
      nativeFocus(input);

      act(() => {
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        HTMLElement.prototype.blur.call(input);
      });

      await waitFor(() => expect(input).toHaveFocus());
    });

    it('does not restore focus for an empty query or a focus move to another element', async () => {
      renderSearchBar();
      const input = getInput();
      const after = screen.getByRole('button', { name: 'After' });
      nativeFocus(input);

      act(() => {
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        HTMLElement.prototype.blur.call(input);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(input).not.toHaveFocus();

      act(() => {
        input.value = 'edge';
        input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: after }));
        after.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(input).not.toHaveFocus();
    });

    it('releases its guards and listeners on unmount', async () => {
      const view = renderSearchBar();
      const { input } = openListbox();
      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'), WAIT);
      expect(Object.prototype.hasOwnProperty.call(input, 'focus')).toBe(true);

      view.unmount();

      expect(Object.prototype.hasOwnProperty.call(input, 'focus')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, 'blur')).toBe(false);
    });
  });

  describe('accessibility', () => {
    it('has no accessibility violations before the plugin attaches', async () => {
      const { container } = renderSearchBar();
      expect(await axe(container)).toHaveNoViolations();
    });

    it('has no accessibility violations with an open listbox', async () => {
      const { container } = renderSearchBar();
      const { input } = openListbox();
      await waitFor(() => expect(input).toHaveAttribute('aria-expanded', 'true'), WAIT);
      expect(await axe(container)).toHaveNoViolations();
    });
  });
});
