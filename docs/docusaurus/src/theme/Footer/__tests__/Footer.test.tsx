import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { axe, toHaveNoViolations } from 'jest-axe';
import FooterWrapper, { FooterLinks } from '../index';

expect.extend(toHaveNoViolations);

type FooterConfig = {
  style?: string;
  links?: unknown[];
  logo?: { alt: string; src: string };
  copyright?: string;
};

let mockFooter: FooterConfig | undefined;

jest.mock(
  '@docusaurus/theme-common',
  () => ({
    useThemeConfig: () => ({ footer: mockFooter }),
    ThemeClassNames: { layout: { footer: { column: 'theme-layout-footer-column' } } },
  }),
  { virtual: true },
);

jest.mock(
  '@theme-original/Footer/LinkItem',
  () => ({
    __esModule: true,
    default: ({ item }: { item: { label?: string; href?: string; to?: string } }) => (
      <a href={item.href ?? item.to}>{item.label}</a>
    ),
  }),
  { virtual: true },
);

jest.mock(
  '@theme-original/Footer/Logo',
  () => ({
    __esModule: true,
    default: ({ logo }: { logo: { alt: string; src: string } }) => <img src={logo.src} alt={logo.alt} />,
  }),
  { virtual: true },
);

jest.mock(
  '@theme-original/Footer/Copyright',
  () => ({
    __esModule: true,
    default: ({ copyright }: { copyright: string }) => <div className="footer__copyright">{copyright}</div>,
  }),
  { virtual: true },
);

jest.mock(
  '@theme-original/Footer/Layout',
  () => ({
    __esModule: true,
    default: ({
      style,
      links,
      logo,
      copyright,
    }: {
      style?: string;
      links?: React.ReactNode;
      logo?: React.ReactNode;
      copyright?: React.ReactNode;
    }) => (
      <footer className={`footer footer--${style}`}>
        <div className="container">
          {links}
          {logo || copyright ? (
            <div className="footer__bottom">
              {logo}
              {copyright}
            </div>
          ) : null}
        </div>
      </footer>
    ),
  }),
  { virtual: true },
);

const columns = [
  {
    title: 'Docs',
    items: [
      { label: 'Getting Started', to: '/getting-started' },
      { label: 'Contributing', to: '/contributing' },
    ],
  },
  {
    title: 'Community',
    className: 'community-column',
    items: [
      { label: 'GitHub', href: 'https://github.com/microsoft/edge-ai' },
      { html: '<a href="/support">Support</a>' },
    ],
  },
];

beforeEach(() => {
  mockFooter = {
    style: 'dark',
    links: columns,
    logo: { alt: 'Microsoft', src: '/img/logo.svg' },
    copyright: 'Copyright Microsoft',
  };
});

describe('FooterWrapper', () => {
  it('renders a visually hidden "Site footer" h2 before the column headings', () => {
    render(<FooterWrapper />);
    const footer = screen.getByRole('contentinfo');
    const h2 = within(footer).getByRole('heading', { level: 2, name: 'Site footer' });
    expect(h2).toHaveClass('ea-sr-only');
    const headings = within(footer).getAllByRole('heading');
    expect(headings[0]).toBe(h2);
    expect(headings.slice(1).map((heading) => heading.tagName)).toEqual(['H3', 'H3']);
  });

  it('labels each column list with its h3 title', () => {
    render(<FooterWrapper />);
    const docsList = screen.getByRole('list', { name: 'Docs' });
    const communityList = screen.getByRole('list', { name: 'Community' });
    const docsHeading = screen.getByRole('heading', { level: 3, name: 'Docs' });
    expect(docsList).toHaveAttribute('aria-labelledby', docsHeading.id);
    expect(within(docsList).getAllByRole('listitem')).toHaveLength(2);
    expect(within(docsList).getByRole('link', { name: 'Contributing' })).toHaveAttribute(
      'href',
      '/contributing',
    );
    expect(within(communityList).getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'href',
      'https://github.com/microsoft/edge-ai',
    );
  });

  it('renders html items as raw markup and applies column classes', () => {
    const { container } = render(<FooterWrapper />);
    const communityList = screen.getByRole('list', { name: 'Community' });
    expect(within(communityList).getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/support');
    expect(container.querySelector('.community-column')).toHaveClass(
      'theme-layout-footer-column',
      'col',
      'footer__col',
    );
  });

  it('renders the logo and copyright', () => {
    render(<FooterWrapper />);
    expect(screen.getByRole('img', { name: 'Microsoft' })).toHaveAttribute('src', '/img/logo.svg');
    expect(screen.getByText('Copyright Microsoft')).toBeInTheDocument();
  });

  it('omits the hidden heading, logo, and copyright when not configured', () => {
    mockFooter = { style: 'light', links: [] };
    const { container } = render(<FooterWrapper />);
    expect(screen.getByRole('contentinfo')).toHaveClass('footer--light');
    expect(screen.queryByRole('heading')).toBeNull();
    expect(container.querySelector('.footer__bottom')).toBeNull();
  });

  it('renders nothing without a footer config', () => {
    mockFooter = undefined;
    const { container } = render(<FooterWrapper />);
    expect(container).toBeEmptyDOMElement();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<FooterWrapper />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('FooterLinks', () => {
  it('renders simple (non-column) links in a single list', () => {
    render(
      <FooterLinks
        links={[
          { label: 'Privacy', href: 'https://example.com/privacy' },
          { label: 'Terms', to: '/terms' },
        ]}
      />,
    );
    const list = screen.getByRole('list');
    expect(list).not.toHaveAttribute('aria-labelledby');
    expect(within(list).getAllByRole('link').map((link) => link.textContent)).toEqual(['Privacy', 'Terms']);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it.each([undefined, []])('renders nothing for %p', (links) => {
    const { container } = render(<FooterLinks links={links} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('has no accessibility violations for simple links', async () => {
    const { container } = render(
      <footer>
        <FooterLinks links={[{ label: 'Privacy', href: 'https://example.com/privacy' }]} />
      </footer>,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
