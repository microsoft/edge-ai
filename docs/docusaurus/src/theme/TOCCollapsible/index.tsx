// Derived from @docusaurus/theme-classic 3.10.2 lib/theme/TOCCollapsible/index.js,
// copyright Facebook, Inc. and affiliates, MIT license.
import React, { useId } from 'react';
import clsx from 'clsx';
import { useCollapsible, Collapsible } from '@docusaurus/theme-common';
import Translate from '@docusaurus/Translate';
import TOCItems from '@theme/TOCItems';
import type { Props } from '@theme/TOCCollapsible';
import styles from '@docusaurus/theme-classic/lib/theme/TOCCollapsible/styles.module.css';

/** Mobile table of contents whose toggle exposes its expanded state and controlled region. */
export default function TOCCollapsibleWrapper({
  toc,
  className,
  minHeadingLevel,
  maxHeadingLevel,
}: Props): React.ReactElement {
  const { collapsed, toggleCollapsed } = useCollapsible({ initialState: true });
  const tocRegionId = useId();

  return (
    <div className={clsx('table-of-contents', className)}>
      <h3 className="table-of-contents__title">In this article</h3>
      <div className={clsx(styles.tocCollapsible, !collapsed && styles.tocCollapsibleExpanded)}>
        <button
          type="button"
          className={clsx(
            'clean-btn',
            styles.tocCollapsibleButton,
            !collapsed && styles.tocCollapsibleButtonExpanded,
          )}
          aria-controls={tocRegionId}
          aria-expanded={!collapsed}
          onClick={toggleCollapsed}
        >
          <Translate
            id="theme.TOCCollapsible.toggleButtonLabel"
            description="The label used by the button on the collapsible TOC component"
          >
            On this page
          </Translate>
        </button>
        <div id={tocRegionId}>
          <Collapsible lazy className={styles.tocCollapsibleContent} collapsed={collapsed}>
            <TOCItems toc={toc} minHeadingLevel={minHeadingLevel} maxHeadingLevel={maxHeadingLevel} />
          </Collapsible>
        </div>
      </div>
    </div>
  );
}
