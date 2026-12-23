import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import BoxCard from '../BoxCard';

expect.extend(toHaveNoViolations);

describe('BoxCard', () => {
  const defaultProps = {
    title: 'Box Title',
    links: [
      { label: 'Link One', href: '/link-1' },
      { label: 'Link Two', href: '/link-2' },
    ],
  };

  it('renders the title as an h3', () => {
    render(<BoxCard {...defaultProps} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Box Title' })).toBeInTheDocument();
  });

  it('renders all links as list items', () => {
    render(<BoxCard {...defaultProps} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Link One' })).toHaveAttribute('href', '/link-1');
    expect(screen.getByRole('link', { name: 'Link Two' })).toHaveAttribute('href', '/link-2');
  });

  it('renders description when provided', () => {
    render(<BoxCard {...defaultProps} description="A box description" />);
    expect(screen.getByText('A box description')).toBeInTheDocument();
  });

  it('omits description when not provided', () => {
    const { container } = render(<BoxCard {...defaultProps} />);
    expect(container.querySelector('.cardDescription')).toBeNull();
  });

  it('renders the icon as a decorative image', () => {
    const { container } = render(<BoxCard {...defaultProps} icon="/img/test.svg" />);
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('src', '/img/test.svg');
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('aria-hidden', 'true');
  });

  it('omits icon when not provided', () => {
    const { container } = render(<BoxCard {...defaultProps} />);
    expect(container.querySelector('img')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<BoxCard {...defaultProps} description="A box description" />);
    const results = await axe(container, {
      rules: { region: { enabled: false } },
    });
    expect(results).toHaveNoViolations();
  });

  it('has no accessibility violations when an icon is provided', async () => {
    const { container } = render(<BoxCard {...defaultProps} icon="/img/test.svg" />);
    const results = await axe(container, {
      rules: { region: { enabled: false } },
    });
    expect(results).toHaveNoViolations();
  });
});
