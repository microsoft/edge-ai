---
description: 'Adopter recipe for accessibility evidence composition: inputs, preparation command, completeness exits, retention, trust anchor, and recomposition'
ms.date: 2026-12-10
---

# Evidence composition adoption

This recipe takes an adopter from authored catalogs and runtime results to a retained evidence bundle through `prepare-evidence`, then to deterministic recomposition. It covers what you author, what the harness produces, and where each command input comes from.

Composition is non-attesting. A bundle records what was observed and what remains unproven; it is not a conformance claim, an audit, or an approval.

## What you author and what the harness produces

| Input                          | Owner              | Preparation input               | Example                                                                                                          |
|--------------------------------|--------------------|---------------------------------|------------------------------------------------------------------------------------------------------------------|
| Asset and journey catalog      | You                | `--asset-catalog`               | [asset-journeys.json](examples/evidence/asset-journeys.json)                                                     |
| Requirement and method catalog | You                | `--requirement-catalog`         | [requirement-methods.json](examples/evidence/requirement-methods.json)                                           |
| Evidence scope                 | You                | `--scope`                       | [evidence-scope.json](examples/evidence/evidence-scope.json)                                                     |
| Runtime results                | The harness        | `--run-results`                 | Current `run-all` output                                                                                         |
| Visual-review summary          | The harness        | `--visual-summary`              | Current `capture-visual-review` output                                                                           |
| Run context and state proofs   | `prepare-evidence` | Generated under `--output-root` | [run-context.json](examples/evidence/run-context.json), [state-proofs.json](examples/evidence/state-proofs.json) |
| Composed and retained evidence | `prepare-evidence` | Generated under `--output-root` | Bundle, manifest, report, summary, and retained allowlist                                                        |

All command inputs resolve inside the repository. The output root must be the
configured accessibility evidence directory. The examples are product-neutral
placeholders: replace the identifiers, digests, and timestamps with your own.
Do not place tracker identifiers, credentials, raw screen-reader speech,
restricted transcript paths, or private reviewer identities in any of them.
Composition rejects secret-bearing keys recursively and rejects
credential-shaped string values.

### Source envelope shape

`run-all` output and visual-review manifests are adapted automatically. Supply this shape directly only when you bring your own runner:

```json
{
  "schemaVersion": "1.0.0",
  "sourceKind": "playwright",
  "producer": "project tests",
  "sourceRunId": "source-1",
  "observedAt": "2026-09-17T11:55:00Z",
  "sourceDigest": "<canonical digest of this envelope without sourceDigest>",
  "results": [
    {
      "resultId": "result-auto",
      "requirementId": "req-keyboard",
      "journeyId": "journey-read",
      "state": "default",
      "method": "runtime-automation",
      "probe": "project-playwright",
      "disposition": "decides",
      "status": "PASS",
      "expected": "The task completes by keyboard",
      "observed": "The task completed",
      "stateProofId": "proof-1",
      "artifactIds": ["proof-record"]
    }
  ],
  "artifacts": [
    {
      "artifactId": "proof-record",
      "path": "proof.json",
      "mediaType": "application/json",
      "sizeBytes": 2,
      "sha256": "<sha256 of proof.json>"
    }
  ]
}
```

Every artifact a result depends on needs `path`, `sizeBytes`, and `sha256`. Composition verifies those bytes against `--artifact-root`. An artifact that cannot be verified never carries a PASS.

## Preparation contract

`prepare-evidence` fails closed when a required catalog, runtime result, visual
manifest, build artifact, or schema input is missing. It writes run context and
state proofs, composes the bundle, verifies visual artifact bytes, builds the
validation manifest and schema report, and atomically replaces the retained
allowlist only after every retained document validates.

## Completeness exits

`compose-evidence` writes the bundle first, then returns a completeness code:

| Exit                 | Meaning                                  |
|----------------------|------------------------------------------|
| `0`                  | The requested completeness level was met |
| Automated-incomplete | Expected automated evidence is missing   |
| Reviewer-incomplete  | Reviewer evidence is pending or invalid  |
| Release-incomplete   | Release evidence cannot be claimed       |

`prepare-evidence` requests automated completeness. The low-level
`compose-evidence` command remains available with
`--require-completeness automated`, `reviewer`, or `release` when an adopter
needs a different completeness policy. Because the bundle is written before
the code is returned, a non-zero exit still leaves a diagnosable bundle on
disk.

## Validation manifest

`prepare-evidence` freezes the Git revision and tracked diff, inventories
generated deliverables, writes a digest-backed command result, and invokes the
same validation functions as `emit-validation-manifest`. It emits both
`accessibility-validation-manifest.json` and
`schema-validation-report.json`; staging requires both whenever an evidence
bundle exists.

A completed command needs a retained `resultArtifactDigest`. A skipped or unavailable command needs a reason and cannot support promotion. Manifest currentness compares the source revision, diff digest, generated inventory, and untracked inventory, then requires every command to have passed. A change to any one of those boundaries makes the manifest non-current.

Public accessibility pages must remain capability-based while the manifest is non-current. A dated assessment or completed PASS statement is permitted only when a build-time check binds it to a current projection with the same revision, scope, methods, and limitations.

## Artifact retention

`prepare-evidence` stages retained evidence into a fresh directory beneath the
output root and atomically replaces the existing retained directory. Staging
uses a closed allowlist:

* `evidence-bundle.json`
* `composition-summary.json` (generated; classifies the run `complete` or `incomplete`)
* `accessibility-validation-manifest.json`
* `schema-validation-report.json`

Each staged file is schema-validated and passed through the privacy guard.
Symlinks, invalid directories, hidden files, and unlisted names are refused.
Automated-incomplete evidence is written for diagnosis but is not promoted into
the retained allowlist.

## Reviewer trust anchor

A reviewer registry proves only its own internal consistency. To let registry records approve reviewer evidence, pass the expected registry digest from a boundary the registry itself does not control:

```bash
--review-registry accessibility/review-registry.json \
--expected-review-registry-digest "$REVIEW_REGISTRY_DIGEST"
```

Source `REVIEW_REGISTRY_DIGEST` from CI configuration or a secret, not from the registry file. Without it, supplements remain diagnostic, reviewer evidence is reported `invalid`, release evidence cannot complete, and the bundle records the reason. A supplied digest that disagrees with the registry is a usage failure.

Detached signatures, signing algorithms, key distribution, and rotation are outside this recipe and need a separate approved security design.

## Recomposition from a prior bundle

To add reviewer supplements to an existing bundle, pass the prior bundle and its digest:

```bash
--prior-bundle artifacts/accessibility/evidence-bundle.json \
--prior-bundle-digest "$PRIOR_BUNDLE_DIGEST" \
--supplement accessibility/supplements/reviewer-result.json
```

Recomposition is deterministic. Supplement order does not affect the result: each evidence cell resolves through its own supersession chain, and the emitted history is sorted by identity. A supplement that supersedes another must name a known predecessor in the same cell and carry that predecessor's digest. Two supplements claiming the same predecessor, or two independent chains for one cell, are rejected rather than silently resolved.

Re-supplying an unchanged supplement that the prior bundle already holds is a no-op. Mutating one is rejected.

## First run checklist

1. Copy the authored catalog and scope examples into your repository and replace their contents.
2. Produce current `run-all` and `capture-visual-review` outputs.
3. Run `runtime_a11y prepare-evidence` with the documented inputs and output root.
4. Read `composition-summary.json` to see whether the run classified as complete or incomplete, and why.
5. Add the trust anchor through the low-level recomposition commands when reviewer evidence must count.
