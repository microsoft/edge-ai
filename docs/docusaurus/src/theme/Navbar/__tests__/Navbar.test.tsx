import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import NavbarWrapper from '../index';

expect.extend(toHaveNoViolations);

jest.mock(
  '@theme-original/Navbar',
  () => ({
    __esModule: true,
    default: () => (
      <nav aria-label="Main">
        <a href="/">Edge AI</a>
        <a href="/docs">Docs</a>
      </nav>
    ),
  }),
  { virtual: true },
);

describe('NavbarWrapper', () => {
  it('renders exactly one named banner landmark', () => {
    render(<NavbarWrapper />);
    const banners = screen.getAllByRole('banner');
    expect(banners).toHaveLength(1);
    expect(banners[0]).toHaveAccessibleName('Edge AI documentation header');
    expect(banners[0].tagName).toBe('HEADER');
  });

  it('wraps the original navbar, which stays the navigation landmark', () => {
    render(<NavbarWrapper />);
    const banner = screen.getByRole('banner', { name: 'Edge AI documentation header' });
    const nav = within(banner).getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/docs');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<NavbarWrapper />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
