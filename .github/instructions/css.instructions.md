---
description: CSS implementation standards for the Edge AI Docusaurus documentation site - Brought to you by microsoft/edge-ai
applyTo: '**/*.css'
---

# CSS Instructions

## Architecture

The public documentation site is Docusaurus 3.10.2. Global site chrome and
design tokens live in:

```text
docs/docusaurus/src/
├── css/custom.css
├── components/
│   └── <component>/styles.module.css
├── pages/styles.module.css
└── theme/
    └── <theme-component>/styles.module.css
```

- Put reusable page, chrome, search, table, Mermaid, focus, and theme tokens in
  `docs/docusaurus/src/css/custom.css`.
- Put component-local styles in CSS Modules beside the TypeScript component.
- Keep styles out of TypeScript, JavaScript, and MDX. Do not add `style` objects
  or direct DOM style writes.

## Design tokens

Use the tokens in `custom.css` instead of duplicating palette, spacing, or
typography values:

```css
.component {
  color: var(--ifm-font-color-base);
  background: var(--ifm-card-background-color);
  border-color: var(--ms-learn-card-border);
}
```

- Add new global tokens to `:root`.
- Add a `[data-theme='dark']` override for every color or surface token.
- Preserve the HVE Core palette and Segoe typography unless a measured WCAG
  2.2 AA contrast result requires a documented exception.
- Use `var(--token, fallback)` when a third-party override may load without the
  global stylesheet.

## Dark and adaptive modes

Dark mode is selected by `[data-theme='dark']`, not `body.dark`.

```css
.notice {
  color: var(--ifm-font-color-base);
  background: var(--ifm-card-background-color);
}

[data-theme='dark'] .notice {
  border-color: var(--ms-learn-card-border);
}
```

Include behavior for every applicable adaptive mode:

- `[data-theme='dark']`
- `@media (forced-colors: active)` with system colors
- `@media (prefers-reduced-motion: reduce)`
- 320 CSS pixel reflow
- Browser zoom and WCAG 1.4.12 text spacing

Do not use a color transition or animation as the only state cue.

## Focus and interaction

- Keep the dual-band `:focus-visible` treatment in `custom.css`.
- Add no focus rule that lowers the 3:1 non-text contrast requirement.
- Preserve keyboard access when changing CSS for hover, menus, sidebar
  disclosures, search, tables, or image zoom.
- Interactive targets must be at least 24 by 24 CSS pixels or satisfy the
  WCAG 2.5.8 spacing exception.
- Do not remove an outline unless an equal or stronger visible focus indicator
  replaces it.

## Links and semantic content

- Keep persistent underlines for content and navigation links so color is not
  the sole distinction.
- Keep table wrappers keyboard-scrollable and named. The native `table` remains
  the semantic table; put scrolling and focus on its wrapper.
- Keep Mermaid SVG text and its title, description, and focus behavior intact.
- Treat an accessibility exception as a visible content issue, not a CSS-only
  workaround.

## Specificity and overrides

- Prefer a single CSS Module class or low-specificity global selector.
- Use `:where()` when it reduces framework override specificity.
- Add a third-party override only after checking the generated Docusaurus or
  plugin selector.
- Document every `!important`; it is allowed only for framework or third-party
  conflicts, browser-defined adaptive modes, or explicit utility behavior.

```css
/* !important is required to override the selected search package's hashed class. */
.example {
  color: var(--example-foreground) !important;
}
```

## Responsive behavior

Start with the narrowest useful layout and progressively enhance:

```css
.component {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

@media (min-width: 768px) {
  .component {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
```

- Use relative units, intrinsic sizing, `minmax(0, 1fr)`, and `clamp()`.
- Never rely on a fixed width that can create page-level horizontal scroll.
- Keep text, controls, and graphics readable under 200 percent zoom and WCAG
  1.4.12 overrides.

## Validation

Before finishing a CSS change, run:

```bash
npm run docs:lint
npm run docs:typecheck
npm run docs:test:coverage
npm run docs:build
npm run ci:docs:test:e2e
```

Inspect the relevant browser journeys in light, dark, forced-colors, 320 CSS
pixel, reduced-motion, zoom, and text-spacing modes. The automated suite and
visual review are evidence, not a substitute for WCAG reasoning.
