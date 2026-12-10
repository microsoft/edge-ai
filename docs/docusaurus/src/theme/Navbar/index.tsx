import React from 'react';
import Navbar from '@theme-original/Navbar';
import type NavbarType from '@theme/Navbar';
import type { WrapperProps } from '@docusaurus/types';

type Props = WrapperProps<typeof NavbarType>;

/**
 * Wraps the navbar in one named banner landmark on every page, including custom
 * pages and the 404 page; the inner nav stays the navigation landmark.
 */
export default function NavbarWrapper(props: Props): React.ReactElement {
  return (
    <header aria-label="Edge AI documentation header">
      <Navbar {...props} />
    </header>
  );
}
