import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import MDXComponents, { Input, ListItem, Table, TaskListItemLabelContext, ownText } from '../MDXComponents';

expect.extend(toHaveNoViolations);

jest.mock(
  '@theme-original/MDXComponents',
  () => ({
    __esModule: true,
    default: {
      p: (props: React.ComponentProps<'p'>) => <p {...props} />,
      ul: (props: React.ComponentProps<'ul'>) => <ul data-original="ul" {...props} />,
      li: (props: React.ComponentProps<'li'>) => <li data-original="li" {...props} />,
    },
  }),
  { virtual: true },
);

const original = (): Record<string, React.ComponentType<Record<string, unknown>>> =>
  jest.requireMock<{ default: Record<string, React.ComponentType<Record<string, unknown>>> }>(
    '@theme-original/MDXComponents',
  ).default;

function renderTable(caption?: string) {
  return render(
    <Table className="docs-table">
      {caption !== undefined && <caption>{caption}</caption>}
      <thead>
        <tr>
          <th>Component</th>
          <th>Purpose</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>010-security-identity</td>
          <td>Identity</td>
        </tr>
      </tbody>
    </Table>,
  );
}

describe('MDXComponents', () => {
  it('keeps the original components and overrides table, li, and input', () => {
    expect(MDXComponents.p).toBe(original().p);
    expect(MDXComponents.ul).toBe(original().ul);
    expect(MDXComponents.table).toBe(Table);
    expect(MDXComponents.li).toBe(ListItem);
    expect(MDXComponents.input).toBe(Input);
  });
});

describe('Table', () => {
  it('wraps the table in a keyboard-focusable group named "Scrollable table"', () => {
    renderTable();
    const group = screen.getByRole('group', { name: 'Scrollable table' });
    expect(group).toHaveAttribute('tabindex', '0');
    expect(group).toHaveClass('tableWrapper');
  });

  it('refines the group name with the caption', () => {
    renderTable('  Component inventory  ');
    expect(screen.getByRole('group', { name: 'Component inventory, scrollable table' })).toBeInTheDocument();
  });

  it('keeps the default name when the caption is empty', () => {
    renderTable('   ');
    expect(screen.getByRole('group', { name: 'Scrollable table' })).toBeInTheDocument();
  });

  it('preserves native table semantics and forwards props to the table', () => {
    renderTable('Component inventory');
    const group = screen.getByRole('group');
    const table = within(group).getByRole('table', { name: 'Component inventory' });
    expect(table).toHaveClass('docs-table');
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Component',
      'Purpose',
    ]);
    expect(within(table).getByRole('cell', { name: '010-security-identity' })).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderTable('Component inventory');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no accessibility violations without a caption', async () => {
    const { container } = renderTable();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('ownText', () => {
  it('collects text from strings, numbers, arrays, and nested elements', () => {
    expect(ownText('Deploy')).toBe('Deploy');
    expect(ownText(3)).toBe('3');
    expect(
      ownText([
        'Run ',
        <code key="code">npm test</code>,
        ' ',
        <strong key="strong">
          now <em>please</em>
        </strong>,
      ]),
    ).toBe('Run npm test now please');
  });

  it('excludes nested lists, including the original MDX list component', () => {
    const OriginalUl = original().ul;
    expect(
      ownText([
        'Parent',
        <ul key="ul">
          <li>child</li>
        </ul>,
        <ol key="ol">
          <li>child</li>
        </ol>,
        <OriginalUl key="mdx">child</OriginalUl>,
      ]),
    ).toBe('Parent');
  });

  it.each([null, undefined, true, false])('returns an empty string for %p', (node) => {
    expect(ownText(node)).toBe('');
  });
});

describe('ListItem and Input', () => {
  function TaskList({ children }: { children: React.ReactNode }) {
    return <ul className="contains-task-list">{children}</ul>;
  }

  it('names a task-list checkbox with the item’s own text', () => {
    render(
      <TaskList>
        <ListItem className="task-list-item">
          <Input type="checkbox" disabled checked readOnly />
          {' Deploy the '}
          <code>blueprint</code>
          <ul>
            <li>Nested step</li>
          </ul>
        </ListItem>
      </TaskList>,
    );
    const checkbox = screen.getByRole('checkbox', { name: 'Deploy the blueprint' });
    expect(checkbox).toBeChecked();
    expect(checkbox.closest('li')).toHaveAttribute('data-original', 'li');
  });

  it('recognises the task-list class among other classes', () => {
    render(
      <TaskList>
        <ListItem className="custom task-list-item">
          <Input type="checkbox" disabled />
          Review
        </ListItem>
      </TaskList>,
    );
    expect(screen.getByRole('checkbox', { name: 'Review' })).toBeInTheDocument();
  });

  it('leaves the checkbox unnamed when the task item has no text', () => {
    render(
      <TaskList>
        <ListItem className="task-list-item">
          <Input type="checkbox" disabled />
        </ListItem>
      </TaskList>,
    );
    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-label');
  });

  it('keeps an author-provided name', () => {
    render(
      <TaskList>
        <ListItem className="task-list-item">
          <Input type="checkbox" disabled aria-label="Custom name" />
          Item text
        </ListItem>
        <ListItem className="task-list-item">
          <span id="external-label">External</span>
          <Input type="checkbox" disabled aria-labelledby="external-label" />
          Other text
        </ListItem>
      </TaskList>,
    );
    expect(screen.getByRole('checkbox', { name: 'Custom name' })).toBeInTheDocument();
    const labelled = screen.getByRole('checkbox', { name: 'External' });
    expect(labelled).not.toHaveAttribute('aria-label');
  });

  it('does not provide a task label for ordinary list items or non-checkbox inputs', () => {
    const seen: Array<string | undefined> = [];
    function Probe() {
      seen.push(React.useContext(TaskListItemLabelContext));
      return null;
    }
    render(
      <>
        <ul>
          <ListItem className="plain">
            Plain item
            <Probe />
          </ListItem>
          <ListItem>
            No class
            <Probe />
          </ListItem>
        </ul>
        <TaskListItemLabelContext.Provider value="Task label">
          <Input type="text" aria-label="Free text" />
        </TaskListItemLabelContext.Provider>
      </>,
    );
    expect(seen).toEqual([undefined, undefined]);
    expect(screen.getByRole('textbox', { name: 'Free text' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Plain item');
  });

  it('has no accessibility violations for a task list', async () => {
    const { container } = render(
      <TaskList>
        <ListItem className="task-list-item">
          <Input type="checkbox" disabled checked readOnly /> Provision the cluster
        </ListItem>
        <ListItem className="task-list-item">
          <Input type="checkbox" disabled readOnly /> Deploy Azure IoT Operations
        </ListItem>
      </TaskList>,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
