import React from 'react';
import type { TOCItem } from '@docusaurus/mdx-loader';

export default function TOCItems({ toc }: { toc: readonly TOCItem[]; [key: string]: unknown }) {
  return (
    <ul className="table-of-contents">
      {toc.map((item) => (
        <li key={item.id}>
          <a href={`#${item.id}`}>{item.value}</a>
        </li>
      ))}
    </ul>
  );
}
