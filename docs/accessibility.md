---
title: Accessibility Statement
description: Edge AI documentation accessibility scope, self-assessment, evidence, limitations, and feedback route
author: Edge AI Team
ms.date: 2026-12-10
ms.topic: reference
keywords:
  - accessibility
  - wcag 2.2 aa
  - screen reader
  - keyboard navigation
  - inclusive design
  - assistive technology
estimated_reading_time: 5
---

## Our commitment

This page records Edge AI's repository-maintained self-assessment of the
documentation site against Web Content Accessibility Guidelines (WCAG) 2.2 at
Level AA. It is not an independent audit, Accessibility Conformance Report,
VPAT, regulatory determination, or a claim that every assistive-technology and
browser combination has been tested.

For the six scoped surfaces and their declared states, the 2026-12-10 evidence
bundle records 47 `PASS` cells and one visual-review `CANT_TELL` cell. WCAG 2.2
AA is claimed only for a criterion with passing evidence for its recorded
method. The unresolved visual cell is not counted as a pass or a conformance
claim.

## Accessibility capabilities

The site includes:

- Keyboard-operable navigation, skip link, sidebar disclosures, navbar Topics
  menu, table of contents, search, tables, Mermaid diagrams, and image zoom.
- Focus movement to the main landmark after client navigation.
- Persistent link underlines and a dual-band visible keyboard-focus indicator.
- Preference-aware light and dark themes, forced-colors support, and reduced
  motion.
- Responsive layouts for 320 CSS pixels, browser zoom, and text spacing.
- Accessible names and roles for search, diagrams, tables, cards, and site
  landmarks.
- Search result-count announcements from a status region inside the main
  landmark.
- Text alternatives for informational images and descriptions for Mermaid
  diagrams.

## Automated validation

The repository runs these blocking checks:

- JSX accessibility lint, type checking, and label-registry consistency.
- 346 Jest behavior tests across 26 suites with 99.14 percent statement
  coverage; the accessible `jest-axe` checks exceed the 80 percent global
  threshold over `src/**/*.{ts,tsx}`.
- Mermaid source validation for exactly one title and description per diagram.
- A strict Docusaurus build that fails on broken links, anchors, and Markdown
  links.
- The configured CI Playwright gate completes with 475 passing cases and five
  intentional skips. The journeys cover axe,
  structure, keyboard, focus, color modes, forced colors, contrast, target
  size, reflow, text zoom, text spacing, search, sidebar behavior, tables,
  diagrams, and image zoom.
- The vendored runtime harness passes 590 Python tests at 95.01 percent
  coverage and 241 Node tests. Its scoped run executes 234 probe runs and emits
  564 results with no `fail` and no quarantined operational failure.
- All six design-intent records pass verification. The evidence composer
  resolves all 48 expected cells with no conflicts.

Automated checks detect only what their methods can observe. A pass from one
automated method is not treated as proof for a criterion that requires human
judgment.

## Visual and interaction parity

Paired 2026-12-09 captures compare Edge AI and HVE Core on the home,
documentation, and search surfaces at desktop and 320 CSS pixel widths in
light, dark, and forced-colors modes. Both sites retain the same MS Learn
navigation, hero, card, content, search, and adaptive-mode system. Differences
are intentional Edge AI content, titles, navigation destinations, and card
inventory.

The paired captures are visual review evidence, not a pixel-diff gate. Keyboard,
focus, responsive, and virtual-screen-reader journeys are covered by the
Playwright and runtime evidence; real assistive-technology review remains a
separate local lane.

## Manual validation

Qualified reviewers use the
[manual accessibility validation guide](accessibility-manual-validation.md) to
cover meaning, cognitive load, focus visibility, and visual review.

Real NVDA calibration is a local Windows lane and has not been executed for
this implementation. Follow the
[real screen-reader calibration guide](accessibility-real-screen-reader.md) and
retain the schema-valid output with the pull request or release that cites it.
Linux CI records this lane as local-only evidence; it does not substitute a
scripted screen reader for a human NVDA session.

## Known limitations

- The current evidence does not include a real NVDA session. The 17 authored
  calibration cases support a future pinned Windows, Chrome, NVDA, and profile
  run; they do not establish behavior on every screen reader, browser,
  operating system, or mobile platform.
- Runtime probes that can only inform a criterion are recorded as advisory
  evidence. Input purpose, use of color, name-in-label, link purpose, and
  visual meaning require additional review.
- Third-party services linked from the site are outside this repository's
  conformance scope.
- The home-page desktop visual-review cell remains `CANT_TELL`. Its screenshot,
  trace, and geometry measurements are retained, but clipped-text and overlap
  candidates are unresolved until a qualified reviewer records an outcome.

## Evidence and non-attestation

Runtime evidence is written under the ignored
`docs/docusaurus/a11y-output/` directory and, in CI, only the allowlisted
retained evidence bundle, validation manifest, schema report, and composition
summary are uploaded.

The evidence tooling and this statement are not a substitute for independent
expert review. Evidence bundles do not authorize external conformance,
procurement, regulatory, or customer claims.

## Report an accessibility issue

Create an
[accessibility issue](https://github.com/microsoft/edge-ai/issues/new?template=accessibility.yml).
Include the public page, exact reproduction steps, browser and operating system,
assistive technology, expected behavior, and the barrier's impact. Remove
credentials and personal or restricted data before submitting evidence.

Support response targets are documented in
[SUPPORT.md](https://github.com/microsoft/edge-ai/blob/main/SUPPORT.md).

## Standards and resources

- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [WAI-ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/)
- [Microsoft Accessibility](https://www.microsoft.com/accessibility)

---

<!-- markdownlint-disable MD036 -->
*🤖 Crafted with precision by ✨Copilot following brilliant human instruction,
then carefully refined by our team of discerning human reviewers.*
<!-- markdownlint-enable MD036 -->
