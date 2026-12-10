# CSS Instructions

The Edge AI documentation site uses Docusaurus 3.10.2.

## File layout

```text
docs/docusaurus/src/css/custom.css
docs/docusaurus/src/components/<component>/styles.module.css
docs/docusaurus/src/pages/styles.module.css
docs/docusaurus/src/theme/<theme-component>/styles.module.css
```

Use `custom.css` for the shared design system and site chrome. Use CSS Modules
for component- or page-local styles. Keep CSS separate from TypeScript, JavaScript,
MDX, and HTML.

## Design system

- Use Infima, MS Learn, and `--ea-*` tokens from `custom.css`.
- Add dark values under `[data-theme='dark']`.
- Preserve Segoe typography and the HVE Core palette unless a measured WCAG
  2.2 AA contrast result requires a documented deviation.
- Keep links underlined; color cannot be the only distinction.

## Accessibility

- Preserve the dual-band `:focus-visible` indicator.
- Keep at least 3:1 contrast for focus and meaningful non-text graphics.
- Keep text at 4.5:1 and large text at 3:1.
- Meet the 24 by 24 CSS pixel target rule or the spacing exception.
- Include 320 CSS pixel, 200 percent zoom, text-spacing, forced-colors, and
  reduced-motion behavior.
- Put keyboard scrolling on named table wrappers, not the table element.
- Preserve Mermaid titles, descriptions, and error recovery.

## Overrides and specificity

Prefer CSS Modules and low-specificity selectors. Use `!important` only for a
framework, plugin, adaptive-mode, or utility conflict, and document why.

## Validation

Run the docs lint, typecheck, component tests, build, and Playwright suite for
every CSS change:

```bash
npm run docs:lint
npm run docs:typecheck
npm run docs:test:coverage
npm run docs:build
npm run ci:docs:test:e2e
```
