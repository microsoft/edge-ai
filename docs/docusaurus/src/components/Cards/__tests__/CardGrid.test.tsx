import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import CardGrid from '../CardGrid';
import { BoxCard, CardGrid as CardGridExport, IconCard } from '..';

expect.extend(toHaveNoViolations);

describe('CardGrid', () => {
  it('renders each child in its own list item', () => {
    render(
      <CardGrid>
        <div>first</div>
        <div>second</div>
      </CardGrid>,
    );
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('first');
    expect(items[1]).toHaveTextContent('second');
  });

  it('applies the default cardGrid class without a column modifier', () => {
    const { container } = render(<CardGrid><div>child</div></CardGrid>);
    expect(container.firstChild).toHaveClass('cardGrid');
    expect(container.firstChild).not.toHaveClass('cardGridTwo');
    expect(container.firstChild).not.toHaveClass('cardGridFour');
  });

  it('applies the 2-column class', () => {
    const { container } = render(<CardGrid columns={2}><div>child</div></CardGrid>);
    expect(container.firstChild).toHaveClass('cardGridTwo');
  });

  it('applies the 4-column class', () => {
    const { container } = render(<CardGrid columns={4}><div>child</div></CardGrid>);
    expect(container.firstChild).toHaveClass('cardGridFour');
  });

  it('re-exports the card components from the barrel', () => {
    expect(CardGridExport).toBe(CardGrid);
    expect(typeof IconCard).toBe('function');
    expect(typeof BoxCard).toBe('function');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <CardGrid>
        <div>child one</div>
        <div>child two</div>
      </CardGrid>,
    );
    const results = await axe(container, {
      rules: { region: { enabled: false } },
    });
    expect(results).toHaveNoViolations();
  });
});
