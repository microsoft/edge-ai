import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import Home from '../index';
import { boxCards, iconCards } from '../../data/hubCards';
import { labelRegistry } from '../../data/labelRegistry';

expect.extend(toHaveNoViolations);

describe('Home page', () => {
  it('renders exactly one level-1 heading from the label registry', () => {
    render(<Home />);
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent(labelRegistry.edgeAi);
  });

  it('offers hero calls to action', () => {
    render(<Home />);
    expect(screen.getByRole('link', { name: 'Get started' })).toHaveAttribute(
      'href',
      '/getting-started',
    );
    expect(screen.getByRole('link', { name: 'Read the platform overview' })).toHaveAttribute(
      'href',
      '/overview',
    );
  });

  it('renders the purpose statement inside a single main landmark', () => {
    render(<Home />);
    const mains = screen.getAllByRole('main');
    expect(mains).toHaveLength(1);
    expect(mains[0]).toHaveTextContent('Azure Arc-enabled Kubernetes with Azure IoT Operations');
  });

  it('labels each content section with its heading', () => {
    render(<Home />);
    const main = screen.getByRole('main');

    const featured = within(main).getByRole('region', { name: 'Featured resources' });
    expect(featured).toHaveAttribute('aria-labelledby', 'featured-title');
    expect(within(featured).getByRole('heading', { level: 2 })).toHaveAttribute('id', 'featured-title');
    expect(within(featured).getByRole('heading', { level: 2 })).toHaveClass('srOnly');

    const deepDive = within(main).getByRole('region', { name: labelRegistry.deepDive });
    expect(deepDive).toHaveAttribute('aria-labelledby', 'deep-dive-title');
  });

  it('renders one featured card per icon card with link names that include the supertitle', () => {
    render(<Home />);
    const featured = screen.getByRole('region', { name: 'Featured resources' });
    expect(within(featured).getAllByRole('article')).toHaveLength(iconCards.length);
    for (const card of iconCards) {
      const link = within(featured).getByRole('link', { name: `${card.supertitle}: ${card.title}` });
      expect(link).toHaveAttribute('href', card.href);
      expect(link).toHaveTextContent(card.title);
    }
  });

  it('renders the deep-dive box cards with their links', () => {
    render(<Home />);
    const deepDive = screen.getByRole('region', { name: labelRegistry.deepDive });
    for (const card of boxCards) {
      expect(within(deepDive).getByRole('heading', { level: 3, name: card.title })).toBeInTheDocument();
      for (const link of card.links) {
        expect(within(deepDive).getAllByRole('link', { name: link.label }).length).toBeGreaterThan(0);
      }
    }
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<Home />);
    const results = await axe(container, {
      rules: { region: { enabled: false } },
    });
    expect(results).toHaveNoViolations();
  });
});
