---
title: Release Draft and Publication Workflow
description: Operate the GitHub-only release draft, trusted provenance, production approval, and publication workflow
author: Edge AI Team
ms.date: 2026-12-11
ms.topic: how-to
keywords:
  - release
  - github actions
  - slsa
  - provenance
  - ghcr
  - acr
  - production
estimated_reading_time: 8
---

## Release Draft and Publication Workflow

This guide describes how a merged Release Please pull request becomes a draft
release, how the protected tag producer creates verified evidence, and when a
reviewer may approve publication.

## In this guide

- [Overview](#overview)
- [Follow the release flow](#follow-the-release-flow)
- [Review release evidence](#review-release-evidence)
- [Approve production](#approve-production)
- [Best Practices](#best-practices)
- [Troubleshooting](#troubleshooting)
- [Related Documentation](#related-documentation)

## Overview

`release-please.yml` owns version selection, the draft Release Please pull
request, the signed release tag, and the draft GitHub Release. Its App token
jobs run in the protected `release-governance` environment.
`slsa-release-producer.yml` is the sole workflow that handles post-tag build,
attestation, verification, registry promotion, and publication.

The signer workflows are called at the full immutable revision recorded in
`security/slsa/builder-policy.json`. The producer passes a closed set of inputs,
requires `github-hosted` runners, preserves full Sigstore bundles, and fails on
missing or unexpected subjects. The builder policy remains non-claiming until
the mapped platform-owner evidence and a real rehearsal are complete.

## Follow the release flow

### Review the Release Please pull request

1. Review the version, changelog, and changed files in the Release Please pull
   request.
2. Confirm the PR Validation workflow passed.
3. Merge the release pull request into `main`.

Do not create a tag or release object manually. Release Please creates the
draft, signs the canonical `vMAJOR.MINOR.PATCH` tag, and pushes that tag with
the Release App identity.

### Follow the post-tag producer

The tag push starts `slsa-release-producer.yml`. The workflow:

1. Authorizes the tag actor, hosted-runner context, protected-ref state, draft
   release, source SHA, main ancestry, tag rulesets, and protected
   environments.
2. Calls the release, application, and WASM signers pinned by full commit SHA.
3. Stages OCI subjects in GHCR and records exact digests and sidecars.
4. Reconciles the fixed GitHub Release asset set and optional SBOM diff.
5. Verifies the draft assets through `check-binary-integrity.yml`.
6. Promotes each verified OCI digest through `slsa-registry-publisher.yml`.
7. Waits at the protected `production` environment.
8. Compares the occupied draft assets again with the verified set, appends
   verification notes, publishes the release, and closes the matching
   milestone.

The producer never moves, deletes, or recreates an immutable tag. Rerun a failed
workflow run or leave the protected draft in place for diagnosis.

## Review release evidence

### Verify the exact release inventory

The draft release must contain:

| Asset                               | Purpose                                               |
|-------------------------------------|-------------------------------------------------------|
| `source-<tag>.tar.gz`               | Explicitly attached source archive                    |
| `source-<tag>.tar.gz.sigstore.json` | Full Sigstore provenance bundle                       |
| `source-<tag>.tar.gz.intoto.jsonl`  | DSSE envelope                                         |
| `dep-sbom.spdx.json`                | SPDX dependency SBOM                                  |
| `dep-sbom.spdx.json.sigstore.json`  | Full Sigstore SBOM-attestation bundle                 |
| `dep-sbom.spdx.json.intoto.jsonl`   | DSSE envelope                                         |
| `manifest.json`                     | Fixed subject, digest, sidecar, and producer manifest |
| `sbom-diff.txt`                     | Informational comparison with the previous release    |

GitHub-generated source archives are outside the attested release inventory.
The `manifest.json` is validated against the independent release asset
inventory; an artifact cannot define its own acceptance policy.

### Verify the OCI publication record

Application and WASM evidence names GHCR staging references and the configured
final GHCR or ACR reference. The protected publisher:

- Verifies the authenticated attestation JSON rather than exit status alone.
- Requires the approved signer workflow and full signer digest.
- Matches subject digest, source ref/digest, builder, predicate, runner, and
  external parameters.
- Rejects extra, missing, substituted, or wrong-signer subjects.
- Copies the exact staging digest; it never rebuilds during publication.
- Fails if an existing final reference points to another digest.

## Approve production

Open the waiting `publish-release` and `promote-oci` deployments in the
`production` environment. Approve only when:

- The producer authorization job passed.
- Release, application, and WASM evidence jobs passed.
- Draft release verification passed.
- OCI evidence verification passed.
- The draft asset set and registry promotion records match the reviewed
  release identity.

Approval permits the protected jobs to publish. Do not flip the draft to public
or copy an OCI digest manually. The producer must have already passed the live
platform controls mapped in `security/slsa/platform-assurance.json`; production
review does not replace those checks or the external owner evidence required
for a future Build Level 3 claim.

## Best Practices

- **Keep the tag immutable**: Do not move, delete, or recreate `v*` release
  tags after creation.
- **Use protected publication only**: Workstation `docker push`, `oras push`,
  `az acr login`, and manual release uploads are outside the supported path.
- **Review the fixed identity**: Confirm the tag, source SHA, signer SHA,
  registry, and artifact manifest describe the intended release.
- **Preserve the non-claim**: A passing workflow run is evidence, not a
  repository-wide Build Level 3 claim. Platform trust and runtime evidence
  remain required.

## Troubleshooting

### Common Issues

#### The producer did not start

**Symptoms**: Release Please created the draft and tag, but no
`slsa-release-producer.yml` run exists.

**Solutions**:

- Confirm Release Please pushed a canonical `vMAJOR.MINOR.PATCH` tag with the
  Release App token.
- Confirm `SLSA Release Producer` exists on `main`.
- Inspect the Release Please and tag creation jobs; a GitHub token-created tag
  may not dispatch another workflow.
- Do not create a replacement tag. Fix the triggering identity and rerun the
  Release Please operation if the tag was not created.

#### Authorization failed

**Symptoms**: The producer stops before invoking a signer.

**Solutions**:

- Verify the actor and actor ID match the installed Release App.
- Verify both tag rulesets are active and the `v*` rules have not drifted.
- Verify `release-governance` and `production` match the environment
  protections in `security/slsa/platform-assurance.json`.
- Confirm the release is draft, targets the tag commit, and is not prerelease.
- Confirm the tag commit is contained in `main`.

#### Release or sidecar inventory failed

**Symptoms**: Verification reports a missing, duplicate, unexpected, or changed
asset.

**Solutions**:

- Download the failed run's prepared-artifact evidence.
- Compare the actual draft asset names with the fixed inventory above.
- Rerun the failed producer only when the immutable tag and existing draft
  remain valid.
- Never replace a draft asset with `--clobber`; the occupancy check requires
  byte-for-byte equality.

#### OCI promotion failed

**Symptoms**: The publisher reports a signer, digest, destination, or
overwrite mismatch.

**Solutions**:

- Confirm staging references begin with
  `ghcr.io/microsoft/edge-ai/slsa-staging/`.
- Confirm the selected final registry matches both application and WASM
  manifests.
- For ACR, verify the federated `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and
  `AZURE_SUBSCRIPTION_ID` secrets and the identity's destination scope.
- Do not overwrite a final tag that resolves to another digest.

#### Production remains waiting

**Symptoms**: Evidence passed, but publication remains in the waiting state.

**Solutions**:

- Confirm the `production` environment has an eligible reviewer.
- Confirm reviewer and admin-bypass policy allow the intended approval.
- Approve only after reviewing both release and registry evidence.

### Debugging Commands

```bash
# List recent draft/tag and producer runs
gh run list --workflow=release-please.yml --limit 10
gh run list --workflow=slsa-release-producer.yml --limit 10

# Inspect a failed producer run
gh run view RUN_ID --log-failed

# Inspect the draft and occupied assets
gh release view v1.2.3 --json isDraft,isPrerelease,assets

# Inspect the immutable tag and source commit
git fetch --tags
git rev-parse v1.2.3^{commit}

# Inspect the mapped repository platform controls
gh api repos/microsoft/edge-ai/rulesets?targets=tag
gh api repos/microsoft/edge-ai/environments/release-governance
gh api repos/microsoft/edge-ai/environments/production

gitsign verify-tag \
  --certificate-identity \
  'https://github.com/microsoft/edge-ai/.github/workflows/release-please.yml@refs/heads/main' \
  --certificate-oidc-issuer \
  'https://token.actions.githubusercontent.com' \
  v1.2.3
```

## Related Documentation

- [Release Workflow](./release-workflow.md) - Architecture, trust boundary, and
  platform-owner actions.
- [Security Scanning](./security-scanning.md) - Security and supply-chain
  scanning controls.
- [GitHub Actions Workflows](./github-actions.md) - Repository workflow
  conventions.
- [GitHub Artifact Attestations](https://docs.github.com/actions/security-for-github-actions/using-artifact-attestations)
- [SLSA Build Track](https://slsa.dev/spec/v1.2/build-requirements)

---

<!-- markdownlint-disable MD036 -->
*🤖 Crafted with precision by ✨Copilot following brilliant human instruction,
then carefully refined by our team of discerning human reviewers.*
<!-- markdownlint-enable MD036 -->
