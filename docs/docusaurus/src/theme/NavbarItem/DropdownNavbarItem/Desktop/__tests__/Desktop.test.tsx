import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import DropdownNavbarItemDesktop, { getNextMenuIndex, resolveMenuItemHref } from '../index';

expect.extend(toHaveNoViolations);

type DropdownProps = React.ComponentProps<typeof DropdownNavbarItemDesktop>;

const items = [
  { label: 'Getting Started', to: '/getting-started' },
  { label: 'Blueprints', href: 'https://example.com/blueprints' },
  { label: 'Observability', to: '/observability' },
];

let rafSpy: jest.SpyInstance;

beforeEach(() => {
  rafSpy = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
});

afterEach(() => {
  rafSpy.mockRestore();
});

function renderDropdown(props: Partial<DropdownProps> = {}) {
  const allProps = { items, label: 'Topics', ...props } as DropdownProps;
  return render(
    <nav aria-label="Main">
      <DropdownNavbarItemDesktop {...allProps} />
      <a href="/outside">Outside</a>
    </nav>,
  );
}

const toggle = (): HTMLElement => screen.getByRole('button', { name: 'Topics' });
const menuItems = (): HTMLElement[] => screen.getAllByRole('menuitem');

describe('resolveMenuItemHref', () => {
  it.each([
    [{ to: '/a', href: '/b' }, '/a'],
    [{ href: '/b' }, '/b'],
    [{ to: '' }, undefined],
    [{}, undefined],
  ])('%p -> %p', (item, expected) => {
    expect(resolveMenuItemHref(item)).toBe(expected);
  });
});

describe('getNextMenuIndex', () => {
  it.each([
    ['ArrowDown', 0, 3, 1],
    ['ArrowDown', 2, 3, 0],
    ['ArrowUp', 1, 3, 0],
    ['ArrowUp', 0, 3, 2],
    ['Home', 2, 3, 0],
    ['End', 0, 3, 2],
    ['a', 0, 3, null],
    ['ArrowDown', 0, 0, null],
  ])('%p from %p of %p -> %p', (key, index, count, expected) => {
    expect(getNextMenuIndex(key, index, count)).toBe(expected);
  });
});

describe('DropdownNavbarItemDesktop', () => {
  it('renders a closed menu button without aria-controls', () => {
    renderDropdown();
    const button = toggle();
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveAttribute('aria-controls');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it.each(['Enter', ' ', 'ArrowDown'])('opens with %p and focuses the first item', (key) => {
    renderDropdown();
    fireEvent.keyDown(toggle(), { key });

    const menu = screen.getByRole('menu', { name: 'Topics' });
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(toggle()).toHaveAttribute('aria-controls', menu.id);
    expect(document.getElementById(menu.id)).toBe(menu);
    expect(menuItems()[0]).toHaveFocus();
    expect(menuItems().map((item) => item.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
  });

  it('opens with ArrowUp and focuses the last item', () => {
    renderDropdown();
    fireEvent.keyDown(toggle(), { key: 'ArrowUp' });

    expect(menuItems()[2]).toHaveFocus();
    expect(menuItems().map((item) => item.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
  });

  it('ignores other keys on the closed button', () => {
    renderDropdown();
    fireEvent.keyDown(toggle(), { key: 'a' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('resolves menu item hrefs from to or href', () => {
    renderDropdown();
    fireEvent.keyDown(toggle(), { key: 'Enter' });
    expect(menuItems().map((item) => item.getAttribute('href'))).toEqual([
      '/getting-started',
      'https://example.com/blueprints',
      '/observability',
    ]);
  });

  it('moves focus with arrow, Home, and End keys using a roving tabindex', () => {
    renderDropdown();
    fireEvent.keyDown(toggle(), { key: 'Enter' });

    fireEvent.keyDown(menuItems()[0], { key: 'ArrowDown' });
    expect(menuItems()[1]).toHaveFocus();
    expect(menuItems()[1]).toHaveAttribute('tabindex', '0');
    expect(menuItems()[0]).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(menuItems()[1], { key: 'End' });
    expect(menuItems()[2]).toHaveFocus();

    fireEvent.keyDown(menuItems()[2], { key: 'ArrowDown' });
    expect(menuItems()[0]).toHaveFocus();

    fireEvent.keyDown(menuItems()[0], { key: 'ArrowUp' });
    expect(menuItems()[2]).toHaveFocus();

    fireEvent.keyDown(menuItems()[2], { key: 'Home' });
    expect(menuItems()[0]).toHaveFocus();

    expect(fireEvent.keyDown(menuItems()[0], { key: 'x' })).toBe(true);
    expect(menuItems()[0]).toHaveFocus();
  });

  it('closes with Escape from a menu item and returns focus to the button', () => {
    renderDropdown();
    fireEvent.keyDown(toggle(), { key: 'Enter' });

    fireEvent.keyDown(menuItems()[1], { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).not.toHaveAttribute('aria-controls');
    expect(toggle()).toHaveFocus();
  });

  it('closes with Escape on the button and keeps focus there', () => {
    renderDropdown();
    fireEvent.mouseEnter(toggle().parentElement as HTMLElement);
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.keyDown(toggle(), { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(toggle()).toHaveFocus();
  });

  it('closes with Escape anywhere in the document while open', () => {
    renderDropdown();
    fireEvent.click(toggle());

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(toggle()).toHaveFocus();
  });

  it('closes after Tab without cancelling the browser focus move', async () => {
    renderDropdown();
    fireEvent.keyDown(toggle(), { key: 'Enter' });

    const notCancelled = fireEvent.keyDown(menuItems()[0], { key: 'Tab' });

    expect(notCancelled).toBe(true);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('toggles on click, focuses the first item, and forwards onClick', () => {
    const onClick = jest.fn();
    renderDropdown({ onClick });

    fireEvent.click(toggle());
    expect(menuItems()[0]).toHaveFocus();
    expect(onClick).toHaveBeenCalledTimes(1);

    fireEvent.click(toggle());
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('closes and calls the item handler when a menu item is clicked', () => {
    const onItemClick = jest.fn((event: React.MouseEvent) => event.preventDefault());
    renderDropdown({ items: [{ label: 'Docs', to: '/docs', onClick: onItemClick }] as DropdownProps['items'] });
    fireEvent.click(toggle());

    fireEvent.click(screen.getByRole('menuitem', { name: 'Docs' }));

    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens on hover without moving focus and closes on mouse leave', () => {
    renderDropdown();
    const container = toggle().parentElement as HTMLElement;

    fireEvent.mouseEnter(container);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
    expect(container).toHaveClass('dropdown--show');

    fireEvent.mouseLeave(container);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on outside pointer and focus events but not inside ones', () => {
    renderDropdown();
    fireEvent.click(toggle());

    fireEvent.mouseDown(menuItems()[0]);
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('link', { name: 'Outside' }));
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(toggle());
    fireEvent.touchStart(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when focus leaves the dropdown', () => {
    renderDropdown();
    fireEvent.click(toggle());
    const outside = screen.getByRole('link', { name: 'Outside' });

    fireEvent.focusOut(menuItems()[0], { relatedTarget: menuItems()[1] });
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.focusOut(menuItems()[1], { relatedTarget: outside });
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(toggle());
    act(() => {
      outside.focus();
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('applies position and class names and renders children instead of the label', () => {
    renderDropdown({ position: 'right', className: 'custom-link', children: 'Custom child' });
    const button = screen.getByRole('button', { name: 'Custom child' });
    expect(button).toHaveClass('navbar__link', 'custom-link');
    expect(button.parentElement).toHaveClass('dropdown--right');
  });

  it('leaves the menu unnamed when the label is not a string', () => {
    renderDropdown({ label: <span>Topics</span> });
    fireEvent.click(screen.getByRole('button', { name: 'Topics' }));
    expect(screen.getByRole('menu')).not.toHaveAttribute('aria-label');
  });

  it('renders menu items from children labels', () => {
    renderDropdown({ items: [{ children: 'Child label', to: '/child' }] as unknown as DropdownProps['items'] });
    fireEvent.click(toggle());
    expect(screen.getByRole('menuitem', { name: 'Child label' })).toHaveAttribute('href', '/child');
  });

  it('opens an empty menu without throwing', () => {
    renderDropdown({ items: [] });
    fireEvent.keyDown(toggle(), { key: 'ArrowUp' });
    expect(screen.getByRole('menu', { hidden: true })).toBeEmptyDOMElement();
  });

  it('cancels a pending focus frame when the menu closes first', () => {
    rafSpy.mockImplementation(() => 7);
    const cancelSpy = jest.spyOn(window, 'cancelAnimationFrame');
    renderDropdown();
    fireEvent.keyDown(toggle(), { key: 'Enter' });
    fireEvent.click(toggle());
    expect(cancelSpy).toHaveBeenCalledWith(7);
    cancelSpy.mockRestore();
  });

  it('has no accessibility violations when closed', async () => {
    const { container } = renderDropdown();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no accessibility violations when open', async () => {
    const { container } = renderDropdown();
    fireEvent.keyDown(toggle(), { key: 'Enter' });
    expect(await axe(container)).toHaveNoViolations();
  });
});
