# Edge AI runtime accessibility harness

Edge AI vendors the runtime accessibility harness so this repository can retain
its own automated, visual, design-intent, and manual evidence. The harness is
evidence tooling; its output is not an accessibility conformance attestation,
VPAT, audit, or regulatory determination.

## Upstream source and license

This directory is derived from
[`microsoft/hve-core`](https://github.com/microsoft/hve-core/tree/9440af5/.github/skills/accessibility/accessibility)
at commit `9440af5`. Both repositories are MIT licensed. Upstream copyright:
Copyright (c) Microsoft Corporation.

The vendored code has been adapted for Edge AI routes, output containment,
evidence privacy, method vocabulary, and known false-pass or evidence-integrity
defects. The retained `package-lock.json` and `uv.lock` are local reproductions;
the harness never uses an unpinned `npx` fetch.

## Included and excluded

Included:

- The Python CLI, probe matrix, schemas, evidence-bundle composer, and
  validation-manifest code.
- The Node Playwright, axe-core, virtual screen-reader, calibration, and visual
  review runners.
- Runtime tests, design-intent fixtures, accessibility references, and the CI
  workflow template the vendored code and evidence model require.

Excluded:

- `scripts/scan.py` and `scripts/scanner_npm/`, because the former fetched
  `@axe-core/cli` without a lockfile.
- `tests/test_scan*.py`, `tests/fuzz_harness.py`, scanner corpus files, and
  unconsumed HTML fixtures.
- The HVE Core `SKILL.md`, `SECURITY.md`, and planner phase references. Edge AI
  uses the HVE Core accessibility authoring agents through the installed
  plugin.
- Ingest-only modules or references with neither a production consumer nor a
  test.
- HVE Core product-only slides, package cards, presentations, and VPAT or
  namespace publication.

## Edge AI changes

- Every output is contained under
  `docs/docusaurus/a11y-output/`; commands reject output paths outside it.
- Probe setup, navigation, emulation, triggers, and browser cleanup fail closed.
- Real screen-reader capture is headed, verifies the foreground browser
  window, reads the root `realScreenReader` configuration, and never labels
  scripted NVDA evidence as human `screen-reader` evidence.
- Calibration fails on zero journeys, unsuccessful aggregates, mismatched
  artifact hashes, and unproven teardown.
- Visual manifests hash final on-disk bytes. Visual capture status is derived
  from measured defects and uncertainty, not from successful screenshot
  creation alone.
- `probe-axe` reports implicated criteria that the structural loop does not
  cover.
- Probes with no applicable target emit `not-applicable` rather than a vacuous
  pass. Timing and zoom checks cover `N;url=` redirects and `user-scalable=0`.
- Heuristic input-purpose, name-in-label, use-of-color, and link-purpose probes
  inform but do not decide those criteria.
- Evidence fields are allowlisted per probe; sensitive text and raw page data
  are omitted or hashed.
- The workflow template validates a fresh staging directory before replacing
  the retained evidence directory.
- Edge AI's case catalog and binding cover 17 document-site cases. It excludes
  HVE Core presentation cases.

## Output and host contract

All generated evidence is written under `docs/docusaurus/a11y-output/`, which is
git-ignored. CI must upload the retained evidence directory as an artifact.

| Host                           | Supported use                                                                                                        |
|--------------------------------|----------------------------------------------------------------------------------------------------------------------|
| Linux CI                       | Attestation authority for `pytest`, `node --test`, `run-all`, visual review, `verify-intent`, and `compose-evidence` |
| macOS                          | Harness tests, `run-all`, and evidence composition                                                                   |
| Windows                        | Harness tests and local probes                                                                                       |
| WSL or Linux                   | Secure `verify-intent` artifact writes and the full evidence chain                                                   |
| Windows with NVDA and Guidepup | Real screen-reader calibration only                                                                                  |

Real NVDA calibration is never labeled as CI evidence. A Windows operator
attaches its retained result to the pull request or release that cites it.

## Install and validate

From the repository root, install the Python and Node environments:

```bash
cd .github/skills/accessibility/accessibility
uv sync --frozen
cd scripts/runtime_a11y
npm ci --ignore-scripts --omit=optional
cd ../../
```

Run the required suites:

```bash
uv run pytest
node --test tests/runtime_a11y/runner
```

`pytest` enforces at least 95 percent coverage through `pyproject.toml`.

## Runtime commands

From `.github/skills/accessibility/accessibility` on Windows:

```powershell
$root = (Resolve-Path ../../../..).Path
$env:PYTHONPATH = (Resolve-Path scripts).Path
$env:RUNTIME_A11Y_CONCURRENCY = "4"
uv run python -m runtime_a11y run-all `
  --config "$root/docs/docusaurus/a11y-runtime.config.json" `
  --out "$root/docs/docusaurus/a11y-output/run-all.json"
```

On POSIX, use `uv run python -m runtime_a11y`; secure `verify-intent` output requires
`dir_fd`, `O_DIRECTORY`, and `O_NOFOLLOW`.

The Edge AI production build must already be available on
`http://127.0.0.1:3001/edge-ai/`. Run the Docusaurus static server from
`docs/docusaurus` with:

```bash
npm run serve:ci
```

Use `capture-visual-review`, `verify-intent`, and `compose-evidence` only with
their output paths under `docs/docusaurus/a11y-output/`. The
`verify-intent` lane runs on WSL or Linux CI because Windows does not provide
the secure POSIX file-creation primitives the validator requires.

## Known limits

- Automated input-purpose, use-of-color, name-in-label, and link-purpose
  observations are heuristic. Their results remain `informs` and cannot
  produce a conformance pass on their own.
- Visual metrics identify candidates for clipping, overlap, overflow, and
  focus appearance. A `candidate` result requires qualified review.
- Real screen-reader results represent one pinned Windows, NVDA, Chrome, and
  profile combination. They do not generalize to VoiceOver or TalkBack.
- Evidence bundles and validation manifests are non-attesting. Human review
  remains required before external publication or procurement use.
