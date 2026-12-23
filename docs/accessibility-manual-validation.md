---
title: Manual accessibility validation
description: Record qualified human review of Edge AI documentation accessibility
ms.date: 2026-12-10
ms.topic: how-to
author: Edge AI Team
---

The automated runtime harness does not decide visual meaning, cognitive clarity, or every assistive-technology experience. Qualified reviewers record those judgments as supplements to the evidence bundle.

## Scope

At a minimum, review:

- The home page, a representative documentation page, search with and without results, the accessibility statement, and a page containing a table and Mermaid diagram.
- Desktop, 320 CSS pixels, 200 percent zoom, text spacing, forced colors, and reduced motion.
- Keyboard-only navigation through the skip link, navbar, mobile drawer, sidebar, table of contents, search, tables, diagrams, and image zoom.
- NVDA on the current Windows and Chrome versions by following [Real screen-reader calibration](accessibility-real-screen-reader.md).

## Run conditions

Record the exact Git commit, build digest, browser version, NVDA version, Windows display scale, zoom, and assistive-technology profile. Review a production build, not the development server.

Do not store credentials, personal data, raw speech transcripts, or page text in retained manual evidence. Use counts, status, and an explanation concise enough to reproduce the issue.

## Result file

Write one JSON object per reviewed matrix cell with `qualified-human-result.schema.json`. Store the files under `docs/docusaurus/a11y-output/manual/`, then pass each file to `compose-evidence` with `--supplement`.

Each result needs:

- A stable supplement, campaign, cell, requirement, journey, fixture, reviewer, qualification, and approval identity.
- The exact source revision, build digest, runtime-config digest, and observation time.
- `PASS`, `FAIL`, `CANT_TELL`, `NOT_ASSESSED`, or `INAPPLICABLE`.
- A redacted observed summary and an explicit limitation.
- A current qualification and approval record, with digests.
- A privacy object with `redacted: true`.
- A canonical digest computed over the final result payload.

The evidence composer rejects missing, unqualified, stale, or digest-mismatched manual results.

## Human-review boundary

Manual review can establish meaning, cognitive load, real screen-reader behavior, and visual focus visibility. It cannot silently change an automated `FAIL` into a pass. Record the reason, rerun the affected lane, and retain both the failed and corrected evidence for auditability.
