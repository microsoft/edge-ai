import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import MobileSidebarWrapper, { drawerFocusables } from '../index';

expect.extend(toHaveNoViolations);

let mockShown = false;
let mockDrawerControls = true;
const mockToggle = jest.fn();

jest.mock(
  '@docusaurus/theme-common/internal',
  () => ({ useNavbarMobileSidebar: () => ({ shown: mockShown, toggle: mockToggle }) }),
  { virtual: true },
);

jest.mock(
  '@theme-original/Navbar/MobileSidebar',
  () => ({
    __esModule: true,
    default: () =>
      mockShown ? (
        <div className="navbar-sidebar">
          {mockDrawerControls ? (
            <>
              <button type="button">Close navigation bar</button>
              <a href="/docs">Docs</a>
              <a href="/blog">Blog</a>
            </>
          ) : (
            <p>Empty drawer</p>
          )}
        </div>
      ) : null,
  }),
  { virtual: true },
);

type WrapperProps = React.ComponentProps<typeof MobileSidebarWrapper>;

function Page() {
  return (
    <>
      <nav aria-label="Main">
        <button type="button" className="navbar__toggle" aria-label="Toggle navigation bar">
          ☰
        </button>
        <MobileSidebarWrapper {...({} as WrapperProps)} />
      </nav>
      <main>
        <a href="/behind">Behind the drawer</a>
      </main>
    </>
  );
}

let rafSpy: jest.SpyInstance;

beforeEach(() => {
  mockShown = false;
  mockDrawerControls = true;
  mockToggle.mockClear();
  rafSpy = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
});

afterEach(() => {
  rafSpy.mockRestore();
});

function openDrawer() {
  mockShown = true;
  const view = render(<Page />);
  return {
    ...view,
    close: () => {
      mockShown = false;
      view.rerender(<Page />);
    },
  };
}

const toggleButton = (): HTMLElement => screen.getByRole('button', { name: 'Toggle navigation bar' });
const closeButton = (): HTMLElement => screen.getByRole('button', { name: 'Close navigation bar' });
const blogLink = (): HTMLElement => screen.getByRole('link', { name: 'Blog' });
const focus = (element: HTMLElement): void => {
  act(() => {
    element.focus();
  });
};

describe('drawerFocusables', () => {
  it('returns rendered, visible, tabbable controls in document order', () => {
    const drawer = document.createElement('div');
    drawer.innerHTML = `
      <a href="/one">One</a>
      <a>No href</a>
      <button type="button" disabled>Disabled</button>
      <button type="button" style="visibility: hidden">Invisible</button>
      <button type="button" id="unrendered">Unrendered</button>
      <span tabindex="-1">Programmatic</span>
      <span tabindex="0">Custom</span>
      <input type="text" aria-label="Field">
    `;
    document.body.appendChild(drawer);
    jest
      .spyOn(drawer.querySelector('#unrendered') as HTMLElement, 'getClientRects')
      .mockReturnValue([] as unknown as DOMRectList);

    try {
      expect(drawerFocusables(drawer).map((element) => element.textContent || element.tagName)).toEqual([
        'One',
        'Custom',
        'INPUT',
      ]);
    } finally {
      drawer.remove();
    }
  });
});

describe('MobileSidebarWrapper', () => {
  it('renders the original sidebar and does nothing while closed', () => {
    render(<Page />);
    expect(document.querySelector('.navbar-sidebar')).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it('moves focus into the drawer when it opens', () => {
    openDrawer();
    expect(closeButton()).toHaveFocus();
  });

  it('leaves focus alone when it is already inside the drawer', () => {
    rafSpy.mockImplementation((callback: FrameRequestCallback) => {
      HTMLElement.prototype.focus.call(document.querySelector('.navbar-sidebar a[href="/blog"]'));
      callback(0);
      return 0;
    });
    openDrawer();
    expect(blogLink()).toHaveFocus();
  });

  it('wraps Tab from the last control to the first and Shift+Tab from the first to the last', () => {
    openDrawer();

    focus(blogLink());
    expect(fireEvent.keyDown(blogLink(), { key: 'Tab' })).toBe(false);
    expect(closeButton()).toHaveFocus();

    expect(fireEvent.keyDown(closeButton(), { key: 'Tab', shiftKey: true })).toBe(false);
    expect(blogLink()).toHaveFocus();
  });

  it('lets Tab move normally between controls inside the drawer', () => {
    openDrawer();
    focus(closeButton());
    expect(fireEvent.keyDown(closeButton(), { key: 'Tab' })).toBe(true);
    focus(blogLink());
    expect(fireEvent.keyDown(blogLink(), { key: 'Tab', shiftKey: true })).toBe(true);
  });

  it('pulls focus back into the drawer when it is outside', () => {
    openDrawer();
    const behind = screen.getByRole('link', { name: 'Behind the drawer' });

    focus(behind);
    expect(fireEvent.keyDown(behind, { key: 'Tab' })).toBe(false);
    expect(closeButton()).toHaveFocus();

    focus(behind);
    expect(fireEvent.keyDown(behind, { key: 'Tab', shiftKey: true })).toBe(false);
    expect(blogLink()).toHaveFocus();
  });

  it('closes the drawer with Escape', () => {
    openDrawer();
    expect(fireEvent.keyDown(closeButton(), { key: 'Escape' })).toBe(false);
    expect(mockToggle).toHaveBeenCalledTimes(1);
  });

  it('ignores other keys', () => {
    openDrawer();
    expect(fireEvent.keyDown(closeButton(), { key: 'ArrowDown' })).toBe(true);
    expect(mockToggle).not.toHaveBeenCalled();
  });

  it('does not trap Tab when the drawer has no focusable controls', () => {
    mockDrawerControls = false;
    openDrawer();
    expect(fireEvent.keyDown(document.body, { key: 'Tab' })).toBe(true);
  });

  it('returns focus to the menu toggle on close when focus was in the drawer', () => {
    const view = openDrawer();
    focus(blogLink());

    view.close();

    expect(toggleButton()).toHaveFocus();
  });

  it('keeps focus where it is on close when focus already moved elsewhere', () => {
    const view = openDrawer();
    const behind = screen.getByRole('link', { name: 'Behind the drawer' });
    focus(behind);

    view.close();

    expect(behind).toHaveFocus();
  });

  it('removes its listener and cancels the pending frame on unmount', () => {
    rafSpy.mockImplementation(() => 11);
    const cancelSpy = jest.spyOn(window, 'cancelAnimationFrame');
    const view = openDrawer();

    view.unmount();

    expect(cancelSpy).toHaveBeenCalledWith(11);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(mockToggle).not.toHaveBeenCalled();
    cancelSpy.mockRestore();
  });

  it('has no accessibility violations with the drawer open', async () => {
    const { container } = openDrawer();
    expect(await axe(container)).toHaveNoViolations();
  });
});
