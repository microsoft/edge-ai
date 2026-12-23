import React from 'react';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import {
  GettingStartedIcon,
  AgentsPromptsIcon,
  InstructionsSkillsIcon,
  WorkflowsIcon,
  DesignThinkingIcon,
  TemplatesExamplesIcon,
} from '..';

expect.extend(toHaveNoViolations);

const icons = [
  { name: 'GettingStartedIcon', Component: GettingStartedIcon },
  { name: 'AgentsPromptsIcon', Component: AgentsPromptsIcon },
  { name: 'InstructionsSkillsIcon', Component: InstructionsSkillsIcon },
  { name: 'WorkflowsIcon', Component: WorkflowsIcon },
  { name: 'DesignThinkingIcon', Component: DesignThinkingIcon },
  { name: 'TemplatesExamplesIcon', Component: TemplatesExamplesIcon },
];

const gradientIcons = [
  { name: 'GettingStartedIcon', Component: GettingStartedIcon },
  { name: 'DesignThinkingIcon', Component: DesignThinkingIcon },
];

describe('Icons', () => {
  it.each(icons)('$name renders a decorative SVG', ({ Component }) => {
    const { container } = render(<Component />);
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it.each(icons)('$name accepts a className prop', ({ Component }) => {
    const { container } = render(<Component className="custom-class" />);
    expect(container.querySelector('svg')).toHaveClass('custom-class');
  });

  it.each(gradientIcons)('$name fills its paths from its own gradient', ({ Component }) => {
    const { container } = render(<Component />);
    const gradientId = container.querySelector('linearGradient')?.getAttribute('id');
    expect(gradientId).toBeTruthy();
    const fills = Array.from(container.querySelectorAll('path[fill^="url("]')).map((path) =>
      path.getAttribute('fill'),
    );
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) {
      expect(fill).toBe(`url(#${gradientId})`);
    }
  });

  it.each(gradientIcons)('$name gives two instances different gradient ids', ({ Component }) => {
    const { container } = render(
      <>
        <Component />
        <Component />
      </>,
    );
    const ids = Array.from(container.querySelectorAll('linearGradient')).map((gradient) =>
      gradient.getAttribute('id'),
    );
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
    const svgs = container.querySelectorAll('svg');
    expect(svgs[0].querySelector('path')).toHaveAttribute('fill', `url(#${ids[0]})`);
    expect(svgs[1].querySelector('path')).toHaveAttribute('fill', `url(#${ids[1]})`);
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <>
        {icons.map(({ name, Component }) => (
          <Component key={name} />
        ))}
      </>,
    );
    const results = await axe(container, {
      rules: { region: { enabled: false } },
    });
    expect(results).toHaveNoViolations();
  });
});
