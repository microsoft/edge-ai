import React from 'react';
import DocSidebarItemLink from '@theme-original/DocSidebarItem/Link';
import type DocSidebarItemLinkType from '@theme/DocSidebarItem/Link';
import type { WrapperProps } from '@docusaurus/types';

type Props = WrapperProps<typeof DocSidebarItemLinkType>;

/**
 * Applies the `accessibleName` custom prop so repeated "Overview" landing links name
 * their section; the name starts with the visible label (WCAG 2.5.3).
 */
export default function DocSidebarItemLinkWrapper(props: Props): React.ReactElement {
  const accessibleName = props.item.customProps?.accessibleName as string | undefined;
  return <DocSidebarItemLink {...props} aria-label={accessibleName} />;
}
