import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import TOCCollapsibleWrapper from '../index';

expect.extend(toHaveNoViolations);

jest.mock(
  '@docusaurus/theme-common',
  () => {
    const ReactModule = jest.requireActual<typeof import('react')>('react');
    return {
      useCollapsible: ({ initialState }: { initialState: boolean }) => {
        const [collapsed, setCollapsed] = ReactModule.useState(initialState);
        return {
          collapsed,
          setCollapsed,
          toggleCollapsed: () => setCollapsed((value: boolean) => !value),
        };
      },
      Collapsible: ({
        collapsed,
        children,
        className,
      }: {
        collapsed: boolean;
        children: React.ReactNode;
        className?: string;
      }) => (collapsed ? null : <div className={className}>{children}</div>),
    };
  },
  { virtual: true },
);
jest.mock(
  '@docusaurus/Translate',
  () => ({ __esModule: true, default: ({ children }: { children: React.ReactNode }) => children }),
  { virtual: true },
);

const toc = [
  { value: 'Prerequisites', id: 'prerequisites', level: 2 },
  { value: 'Deploy', id: 'deploy', level: 2 },
];

describe('TOCCollapsibleWrapper', () => {
  it('starts collapsed with aria-expanded=false and aria-controls pointing at an existing element', () => {
    const { container } = render(<TOCCollapsibleWrapper toc={toc} className="custom-toc" />);
    const toggle = screen.getByRole('button', { name: 'On this page' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const controlsId = toggle.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();
    expect(container.ownerDocument.getElementById(controlsId as string)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.firstChild).toHaveClass('table-of-contents', 'custom-toc');
  });

  it('toggles the expanded state and reveals the table of contents in the controlled element', () => {
    const { container } = render(<TOCCollapsibleWrapper toc={toc} />);
    const toggle = screen.getByRole('button', { name: 'On this page' });

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveClass('tocCollapsibleButtonExpanded');
    const region = container.ownerDocument.getElementById(toggle.getAttribute('aria-controls') as string);
    expect(region).toContainElement(screen.getByRole('link', { name: 'Deploy' }));

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('gives each instance a unique controlled region id', () => {
    render(
      <>
        <TOCCollapsibleWrapper toc={toc} />
        <TOCCollapsibleWrapper toc={toc} />
      </>,
    );
    const [first, second] = screen.getAllByRole('button', { name: 'On this page' });
    expect(first.getAttribute('aria-controls')).not.toBe(second.getAttribute('aria-controls'));
  });

  it('renders the "In this article" heading', () => {
    render(<TOCCollapsibleWrapper toc={toc} />);
    expect(screen.getByRole('heading', { level: 3, name: 'In this article' })).toBeInTheDocument();
  });

  it.each([false, true])('has no accessibility violations (expanded: %p)', async (expanded) => {
    const { container } = render(<TOCCollapsibleWrapper toc={toc} />);
    if (expanded) {
      fireEvent.click(screen.getByRole('button', { name: 'On this page' }));
    }
    expect(await axe(container)).toHaveNoViolations();
  });
});
