// The Markdown plugins are ESM-only; the configuration test only needs their identities.
jest.mock('remark-github-blockquote-alert', () => ({ __esModule: true, default: function remarkGithubAlert() {} }));
jest.mock('remark-directive', () => ({ __esModule: true, default: function remarkDirective() {} }));
jest.mock('../../plugins/remark-table-caption.mjs', () => ({ __esModule: true, default: function remarkTableCaption() {} }));
jest.mock('../../plugins/rehype-table-scope.mjs', () => ({ __esModule: true, default: function rehypeTableScope() {} }));

import config from '../../docusaurus.config';

describe('Docusaurus configuration', () => {
  it('sets correct site metadata', () => {
    expect(config.title).toBe('Edge AI Platform');
    expect(config.url).toBe('https://microsoft.github.io');
    expect(config.baseUrl).toBe('/edge-ai/');
    expect(config.organizationName).toBe('microsoft');
    expect(config.projectName).toBe('edge-ai');
  });

  it('fails the build on broken links, anchors, and Markdown links', () => {
    expect(config.onBrokenLinks).toBe('throw');
    expect(config.onBrokenAnchors).toBe('throw');
    const markdown = config.markdown as Record<string, unknown>;
    const hooks = markdown.hooks as Record<string, unknown>;
    expect(hooks.onBrokenMarkdownLinks).toBe('throw');
  });

  it('registers the table naming and alert Markdown plugins', () => {
    const presets = config.presets as Array<[string, Record<string, unknown>]>;
    const docsOptions = presets[0][1].docs as Record<string, Array<{ name: string }>>;
    expect(docsOptions.remarkPlugins.map((plugin) => plugin.name)).toEqual([
      'remarkGithubAlert',
      'remarkDirective',
      'remarkTableCaption',
    ]);
    expect(docsOptions.rehypePlugins.map((plugin) => plugin.name)).toEqual(['rehypeTableScope']);
  });

  it('disables the blog', () => {
    const presets = config.presets as Array<[string, Record<string, unknown>]>;
    const classicOptions = presets[0][1];
    expect(classicOptions.blog).toBe(false);
  });

  it('serves docs from the parent directory', () => {
    const presets = config.presets as Array<[string, Record<string, unknown>]>;
    const docsOptions = presets[0][1].docs as Record<string, unknown>;
    expect(docsOptions.path).toBe('../');
    expect(docsOptions.routeBasePath).toBe('/');
  });

  it('includes the client redirect plugin', () => {
    const plugins = config.plugins as Array<unknown>;
    const redirectPlugin = plugins.find(
      (p) => Array.isArray(p) && p[0] === '@docusaurus/plugin-client-redirects',
    );
    expect(redirectPlugin).toBeDefined();
  });

  it('includes the search plugin', () => {
    const themes = config.themes as Array<unknown>;
    const searchTheme = themes?.find(
      (t) => Array.isArray(t) && t[0] === '@easyops-cn/docusaurus-search-local',
    );
    expect(searchTheme).toBeDefined();
  });

  it('respects color scheme preference', () => {
    const themeConfig = config.themeConfig as Record<string, unknown>;
    const colorMode = themeConfig.colorMode as Record<string, unknown>;
    expect(colorMode.respectPrefersColorScheme).toBe(true);
  });
});
