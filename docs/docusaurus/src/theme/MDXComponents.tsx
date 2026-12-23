import React from 'react';
import MDXComponents from '@theme-original/MDXComponents';

/**
 * Wraps Markdown tables in a named, keyboard-focusable scroll group (WCAG 2.1.1,
 * axe scrollable-region-focusable). The wrapper, not the table, takes the tab stop
 * so native screen-reader table navigation keeps working. A group rather than a
 * region avoids duplicate landmarks on pages with several tables. The name is set
 * at build time and refined on the client with the table's caption.
 */
export function Table(props: React.ComponentProps<'table'>): React.ReactElement {
  const wrapperRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const wrapper = wrapperRef.current;
    const caption = wrapper?.querySelector('caption')?.textContent?.trim();
    if (wrapper && caption) {
      wrapper.setAttribute('aria-label', `${caption}, scrollable table`);
    }
  }, []);

  return (
    // jsx-a11y-x/no-noninteractive-tabindex does not model focusable scroll containers.
    <div
      className="tableWrapper"
      ref={wrapperRef}
      role="group"
      aria-label="Scrollable table"
      // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table {...props} />
    </div>
  );
}

export const TaskListItemLabelContext = React.createContext<string | undefined>(undefined);

const NESTED_LIST_TYPES = new Set<unknown>(['ul', 'ol', MDXComponents.ul]);

/** Text of a list item's own content, excluding nested lists that carry their own labels. */
export function ownText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(ownText).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return NESTED_LIST_TYPES.has(node.type) ? '' : ownText(node.props.children);
  }
  return '';
}

const OriginalListItem = MDXComponents.li as React.ComponentType<React.ComponentProps<'li'>>;

/** GFM task-list items name their checkbox with the item's own text (WCAG 1.3.1, 4.1.2). */
export function ListItem(props: React.ComponentProps<'li'>): React.ReactElement {
  const item = <OriginalListItem {...props} />;
  if (!props.className?.split(/\s+/).includes('task-list-item')) {
    return item;
  }
  const label = ownText(props.children).replace(/\s+/g, ' ').trim();
  return <TaskListItemLabelContext.Provider value={label || undefined}>{item}</TaskListItemLabelContext.Provider>;
}

export function Input(props: React.ComponentProps<'input'>): React.ReactElement {
  const taskLabel = React.useContext(TaskListItemLabelContext);
  const unnamed = !props['aria-label'] && !props['aria-labelledby'];
  const ariaLabel = props.type === 'checkbox' && unnamed ? taskLabel : props['aria-label'];
  return <input {...props} aria-label={ariaLabel} />;
}

export default {
  ...MDXComponents,
  table: Table,
  li: ListItem,
  input: Input,
};
