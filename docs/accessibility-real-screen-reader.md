---
title: Real screen-reader calibration
description: Run the Edge AI documentation screen-reader calibration lane on Windows with NVDA
ms.date: 2026-12-10
ms.topic: how-to
author: Edge AI Team
---

The real screen-reader lane validates Edge AI's search keyboard paths and status announcements with NVDA and Chrome. It is a local Windows lane; Linux CI does not simulate an attestation by using a scripted screen reader.

## Prerequisites

- Windows with an interactive desktop.
- NVDA installed and configured for the same browser profile used by the run.
- Google Chrome installed.
- Python 3.12 with the harness virtual environment synchronized.
- The optional Guidepup package installed:

  ```powershell
  Set-Location .github/skills/accessibility/accessibility/scripts/runtime_a11y
  npm ci --ignore-scripts --include=optional
  Set-Location ../../../../
  ```

## Run the prerequisite check

From the repository root:

```powershell
$env:PYTHONPATH = (Resolve-Path .github/skills/accessibility/accessibility/scripts).Path
uv run --project .github/skills/accessibility/accessibility python -m runtime_a11y `
  run-calibration `
  --config docs/docusaurus/a11y-runtime.config.json `
  --prerequisite-only
```

Do not continue if the result reports that NVDA or the desktop is unavailable.

## Run one journey

Stop using the keyboard and mouse while the following warning is displayed. The harness controls NVDA, Chrome, keyboard focus, and page input.

```powershell
$env:PYTHONPATH = (Resolve-Path .github/skills/accessibility/accessibility/scripts).Path
uv run --project .github/skills/accessibility/accessibility python -m runtime_a11y `
  run-calibration `
  --config docs/docusaurus/a11y-runtime.config.json `
  --journey search-keyboard-reachability
```

The second configured journey is `search-status-announcement`. Run each journey separately when reproducing a result so the evidence identity remains easy to review.

## Evidence

Calibration writes schema-valid evidence under `docs/docusaurus/a11y-output/calibration/`. The folder is intentionally ignored by Git. Attach the calibration output to the pull request or release that relies on it, and keep the original retained artifact with that attachment.

A successful process exit is necessary but not sufficient. Review the result's `aggregate.status`, journey count, cleanup proof, profile fingerprint, artifact digests, and limitations before citing it.

## Positive control

The harness's integrity case uses the served calibration fixture at `/edge-ai/accessibility/screen-reader-calibration.html`. It exposes a named checkbox and two headings. This checks that the screen reader, browser window binding, and capture pipeline are reading the intended page before a site-specific judgment is trusted.

## Safety boundary

If the browser loses foreground focus, the harness stops instead of synthesizing more keys. If it cannot prove that NVDA stopped, the run remains unsuccessful even when the accessibility assertions passed.
