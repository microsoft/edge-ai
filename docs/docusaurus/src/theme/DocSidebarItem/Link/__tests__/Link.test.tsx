import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import type { PropSidebarItemLink } from '@docusaurus/plugin-content-docs';
import DocSidebarItemLinkWrapper from '../index';

expect.extend(toHaveNoViolations);

const mockOriginalLink = jest.fn();

jest.mock(
  '@theme-original/DocSidebarItem/Link',
  () => ({
    __esModule: true,
    default: (props: { item: PropSidebarItemLink; 'aria-label'?: string }) => {
      mockOriginalLink(props);
      return (
        <li className="menu__list-item">
          <a className="menu__link" href={props.item.href} aria-label={props['aria-label']}>
            {props.item.label}
          </a>
        </li>
      );
    },
  }),
  { virtual: true },
);

function renderLink(item: PropSidebarItemLink) {
  return render(
    <ul>
      <DocSidebarItemLinkWrapper item={item} activePath="/docs/other" level={1} index={0} />
    </ul>,
  );
}

beforeEach(() => {
  mockOriginalLink.mockClear();
});

describe('DocSidebarItemLinkWrapper', () => {
  it('passes customProps.accessibleName to the original link as aria-label', () => {
    renderLink({
      type: 'link',
      label: 'Overview',
      href: '/getting-started',
      customProps: { accessibleName: 'Overview: Getting Started' },
    });

    const link = screen.getByRole('link', { name: 'Overview: Getting Started' });
    expect(link).toHaveTextContent('Overview');
    expect(mockOriginalLink).toHaveBeenCalledWith(
      expect.objectContaining({ 'aria-label': 'Overview: Getting Started', activePath: '/docs/other', level: 1 }),
    );
  });

  it('leaves the visible label as the name when there is no accessibleName', () => {
    renderLink({ type: 'link', label: 'Install', href: '/install' });

    const link = screen.getByRole('link', { name: 'Install' });
    expect(link).not.toHaveAttribute('aria-label');
    expect(mockOriginalLink.mock.calls[0][0]['aria-label']).toBeUndefined();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderLink({
      type: 'link',
      label: 'Overview',
      href: '/getting-started',
      customProps: { accessibleName: 'Overview: Getting Started' },
    });
    expect(await axe(container)).toHaveNoViolations();
  });
});
