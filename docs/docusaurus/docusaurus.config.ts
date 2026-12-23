import type { Config } from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';
import type { PrismTheme } from 'prism-react-renderer';
import { themes as prismThemes } from 'prism-react-renderer';
import remarkGithubAlert from 'remark-github-blockquote-alert';
import remarkDirective from 'remark-directive';
import remarkTableCaption from './plugins/remark-table-caption.mjs';
import rehypeTableScope from './plugins/rehype-table-scope.mjs';
import { labelRegistry } from './src/data/labelRegistry';

const repoUrl = 'https://github.com/microsoft/edge-ai';

// Light-theme token colors raised to at least 4.5:1 against the #f6f8fa code block background.
const accessibleTokenColors: Array<[string, string]> = [
  ['comment', '#505050'],
  ['url', '#00756f'],
  ['string', '#c9105f'],
];

const accessibleGithubPrismTheme: PrismTheme = {
  ...prismThemes.github,
  styles: prismThemes.github.styles.map((entry) => {
    const match = accessibleTokenColors.find(([type]) => entry.types.includes(type));
    return match ? { ...entry, style: { ...entry.style, color: match[1] } } : entry;
  }),
};

const config: Config = {
  title: labelRegistry.edgeAi,
  tagline: 'Enterprise-grade edge AI infrastructure',
  favicon: 'assets/logo.png',

  future: {
    v4: true,
  },

  url: 'https://microsoft.github.io',
  baseUrl: '/edge-ai/',

  organizationName: 'microsoft',
  projectName: 'edge-ai',
  trailingSlash: false,

  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  onDuplicateRoutes: 'throw',

  markdown: {
    // Plain .md files parse as CommonMark; only .mdx files use MDX.
    format: 'detect',
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: 'throw',
    },
  },

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  presets: [
    [
      'classic',
      {
        docs: {
          path: '../',
          routeBasePath: '/',
          sidebarPath: './sidebars.js',
          exclude: [
            'docusaurus/**',
            'images/**',
            '**/node_modules/**',
            'assets/**',
            '_parts/**',
            '_server/**',
          ],
          editUrl: ({ docPath }) => `${repoUrl}/tree/main/docs/${docPath}`,
          remarkPlugins: [remarkGithubAlert, remarkDirective, remarkTableCaption],
          rehypePlugins: [rehypeTableScope],
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  clientModules: ['./src/clientModules/imageZoomKeyboard.ts'],

  themes: [
    '@docusaurus/theme-mermaid',
    [
      '@easyops-cn/docusaurus-search-local',
      {
        hashed: true,
        docsDir: '../',
        docsRouteBasePath: '/',
        indexBlog: false,
        language: ['en'],
        // Target-page highlighting injects <mark> elements and scrolls to them, which
        // causes spurious screen-reader announcements and focus jumps.
        highlightSearchTermsOnTargetPage: false,
        explicitSearchResultPath: true,
      },
    ],
  ],

  plugins: [
    [
      '@docusaurus/plugin-client-redirects',
      {
        redirects: [
          { from: '/docs/getting-started', to: '/getting-started/' },
          { from: '/docs/contributing', to: '/contributing/' },
          { from: '/docs/observability', to: '/observability/' },
          { from: '/docs/build-cicd', to: '/build-cicd/' },
          { from: '/docs/project-planning', to: '/project-planning/' },
          { from: '/docs/solution-adr-library', to: '/solution-adr-library/' },
          {
            from: '/docs/solution-security-plan-library',
            to: '/solution-security-plan-library/',
          },
          {
            from: '/docs/solution-technology-paper-library',
            to: '/solution-technology-paper-library/',
          },
        ],
      },
    ],
    'docusaurus-plugin-image-zoom',
  ],

  themeConfig: {
    image: 'assets/logo.png',
    zoom: {
      // Keep in sync with ZOOM_IMAGE_SELECTOR in src/clientModules/imageZoomKeyboard.ts.
      selector: '.markdown :not(em) > img',
      background: {
        light: 'rgb(255, 255, 255)',
        dark: 'rgb(31, 31, 31)',
      },
    },
    colorMode: {
      respectPrefersColorScheme: true,
    },
    mermaid: {
      theme: { light: 'neutral', dark: 'dark' },
    },
    docs: {
      sidebar: {
        hideable: true,
        autoCollapseCategories: true,
      },
    },
    navbar: {
      title: labelRegistry.edgeAi,
      logo: {
        // Decorative: the adjacent title names the home link.
        alt: '',
        src: 'assets/logo.png',
        width: 26,
        height: 26,
      },
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'docsSidebar',
          position: 'left',
          label: labelRegistry.documentation,
        },
        {
          type: 'dropdown',
          label: labelRegistry.topics,
          position: 'left',
          items: [
            { label: labelRegistry.gettingStarted, to: '/getting-started' },
            { label: labelRegistry.buildCicd, to: '/build-cicd' },
            { label: labelRegistry.observability, to: '/observability' },
            { label: labelRegistry.projectPlanning, to: '/project-planning' },
            { label: labelRegistry.solutionAdrLibrary, to: '/solution-adr-library' },
          ],
        },
        {
          href: repoUrl,
          label: labelRegistry.github,
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: labelRegistry.documentation,
          items: [
            { label: labelRegistry.gettingStarted, to: '/getting-started' },
            { label: labelRegistry.contributing, to: '/contributing' },
            { label: labelRegistry.buildCicd, to: '/build-cicd' },
            { label: labelRegistry.observability, to: '/observability' },
            { label: labelRegistry.projectPlanning, to: '/project-planning' },
          ],
        },
        {
          title: labelRegistry.resources,
          items: [
            { label: labelRegistry.accessibility, to: '/accessibility' },
            {
              label: 'Report an accessibility issue',
              href: `${repoUrl}/issues/new?template=accessibility.yml`,
            },
            { label: labelRegistry.security, href: `${repoUrl}/blob/main/SECURITY.md` },
            { label: labelRegistry.support, href: `${repoUrl}/blob/main/SUPPORT.md` },
          ],
        },
        {
          title: labelRegistry.community,
          items: [
            {
              label: labelRegistry.github,
              href: repoUrl,
            },
          ],
        },
      ],
      copyright: `© Microsoft ${new Date().getFullYear()}. Built with the ${labelRegistry.edgeAi}.`,
    },
    prism: {
      theme: accessibleGithubPrismTheme,
      darkTheme: prismThemes.dracula,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
