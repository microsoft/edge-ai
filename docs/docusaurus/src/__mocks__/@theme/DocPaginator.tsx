import React from 'react';
import type { PropNavigationLink } from '@docusaurus/plugin-content-docs';

export default function DocPaginator({
  previous,
  next,
  className,
}: {
  previous?: PropNavigationLink;
  next?: PropNavigationLink;
  className?: string;
}) {
  return (
    <nav className={className} aria-label="Docs pages">
      {previous && (
        <a href={previous.permalink}>
          <span>Previous</span> {previous.title}
        </a>
      )}
      {next && (
        <a href={next.permalink}>
          <span>Next</span> {next.title}
        </a>
      )}
    </nav>
  );
}
