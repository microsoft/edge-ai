import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import HeroSection from '..';

expect.extend(toHaveNoViolations);

describe('HeroSection', () => {
  it('renders title and subtitle', () => {
    render(<HeroSection title="Hello World" subtitle="A subtitle" />);
    expect(screen.getByText('Hello World')).toBeInTheDocument();
    expect(screen.getByText('A subtitle')).toBeInTheDocument();
  });

  it('renders the title in an h1 that names the hero region', () => {
    render(<HeroSection title="Heading" subtitle="Sub" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Heading');
    expect(screen.getByRole('region', { name: 'Heading' })).toBeInTheDocument();
  });

  it('renders call-to-action links with primary and secondary styles', () => {
    render(
      <HeroSection
        title="Title"
        subtitle="Sub"
        cta={[
          { label: 'Get started', href: '/start', primary: true },
          { label: 'Learn more', href: '/learn' },
        ]}
      />,
    );
    const primary = screen.getByRole('link', { name: 'Get started' });
    const secondary = screen.getByRole('link', { name: 'Learn more' });
    expect(primary).toHaveAttribute('href', '/start');
    expect(primary).toHaveClass('heroCtaPrimary');
    expect(secondary).toHaveAttribute('href', '/learn');
    expect(secondary).toHaveClass('heroCtaSecondary');
  });

  it('omits the call-to-action group when no links are given', () => {
    const { container } = render(<HeroSection title="Title" subtitle="Sub" cta={[]} />);
    expect(container.querySelector('.heroCta')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <HeroSection
        title="Hello World"
        subtitle="A subtitle"
        cta={[{ label: 'Get started', href: '/start', primary: true }]}
      />,
    );
    const results = await axe(container, {
      rules: { region: { enabled: false } },
    });
    expect(results).toHaveNoViolations();
  });
});
