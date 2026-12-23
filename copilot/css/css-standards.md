# CSS Coding Standards

These standards apply to the Edge AI Docusaurus documentation site.

## Structure

Global style ownership:

| File                                  | Responsibility                                                           |
|---------------------------------------|--------------------------------------------------------------------------|
| `docs/docusaurus/src/css/custom.css`  | Infima tokens, MS Learn tokens, global chrome, accessibility adaptations |
| `src/components/**/styles.module.css` | Component layout and states                                              |
| `src/pages/styles.module.css`         | Page composition                                                         |
| `src/theme/**/styles.module.css`      | Swizzled Docusaurus theme behavior                                       |

Use CSS Modules for local classes and semantic CSS for framework globals. Do
not add inline styles.

## Tokens and modes

Use existing custom properties before a literal color, font, spacing, or
background:

```css
.cardTitle {
  color: var(--ifm-link-color);
  min-height: 24px;
}

[data-theme='dark'] .cardTitle {
  color: var(--ifm-color-primary-light);
}
```

Every color-bearing token needs a dark-mode decision and contrast evidence in
both modes. Forced-colors rules use system keywords such as `Canvas`,
`CanvasText`, `Highlight`, and `HighlightText`.

## Accessibility invariants

- Text: at least 4.5:1, or 3:1 for large text.
- Focus and meaningful non-text graphics: at least 3:1.
- Home hero text: at least 7:1 at the lightest gradient stop.
- Targets: 24 by 24 CSS pixels or WCAG 2.5.8 spacing.
- No page-level horizontal scrolling at 320 CSS pixels.
- No loss of content or function at 200 percent zoom.
- No clipping under line height 1.5, paragraph spacing 2em, letter spacing
  0.12em, and word spacing 0.16em.
- Respect `prefers-reduced-motion`.

## Specificity

Keep selectors shallow. Prefer one semantic class, a CSS Module, or `:where()`.
Use a framework selector only when the generated Docusaurus markup requires it.

Document the reason for `!important` on the preceding line. Use it for upstream
plugin classes, CSS custom-property overrides, forced-colors ownership, or
accessibility utility behavior only.

## Responsive patterns

```css
.grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

@media (min-width: 768px) {
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
```

Avoid fixed widths, negative page margins, deep nesting, and layout that assumes
text fits on one line.

## Review

Validate color mode, forced colors, keyboard focus, target size, reflow,
text zoom, text spacing, reduced motion, and screen-reader names through the
Docusaurus Jest and Playwright suites. Record intentional contrast deviations
from HVE Core with the old value, new value, and measured ratio.
