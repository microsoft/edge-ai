---
title: Protected GitHub Release Workflow
description: Reference for the GitHub-only Edge AI trusted release producer, signer policy, publication gates, and SLSA evidence boundary
author: Edge AI Team
ms.date: 2026-12-11
ms.topic: concept
keywords:
  - release
  - github actions
  - slsa
  - provenance
  - trusted builder
  - ghcr
  - acr
  - github pages
estimated_reading_time: 10
---

## Protected GitHub Release Workflow

Edge AI uses GitHub as the supported build and release control plane. Azure
DevOps release and registry publication paths are decommissioned and fail
closed. Production release work follows a Release App draft/tag creator, pinned
family-specific signers, a sole post-tag producer, and protected publication
jobs.

## In this guide

- [Overview](#overview)
- [Workflow architecture](#workflow-architecture)
- [Trust and claim boundary](#trust-and-claim-boundary)
- [Prepare a release](#prepare-a-release)
- [Configure platform controls](#configure-platform-controls)
- [Verify released evidence](#verify-released-evidence)
- [Best Practices](#best-practices)
- [Troubleshooting](#troubleshooting)
- [Related Documentation](#related-documentation)

## Overview

The release architecture separates authorization, package creation,
attestation, verification, and publication.

| Stage                  | Owner                                                        | Result                                                 |
|------------------------|--------------------------------------------------------------|--------------------------------------------------------|
| Draft and tag          | `.github/workflows/release-please.yml`                       | Draft release and signed canonical tag                 |
| Platform assurance     | `security/slsa/platform-assurance.json`                      | Mapped runtime and platform-owner trust evidence       |
| Package and attest     | Pinned family signers in `security/slsa/builder-policy.json` | Exact subject digests, manifests, and sidecars         |
| Post-tag orchestration | `.github/workflows/slsa-release-producer.yml`                | One release identity and one publication path          |
| Release verification   | `.github/workflows/check-binary-integrity.yml`               | Exact release inventory and semantic provenance policy |
| OCI verification       | `.github/workflows/slsa-registry-publisher.yml`              | Digest-identical GHCR/ACR promotion                    |
| Pages verification     | `.github/workflows/pages-deploy.yml`                         | Verified documentation site and SBOM evidence          |
| Final publication      | Protected `production` jobs                                  | Approved GitHub Release and registry state             |

The sole post-tag producer does not create the release or tag. It is triggered
only by the protected `vMAJOR.MINOR.PATCH` tag push from the Release App.

## Workflow architecture

### Release identity

`release-please.yml` uses the installed GitHub App to create the draft and signs
the annotated tag with Gitsign/OIDC. The producer authorizes:

- Repository: `microsoft/edge-ai`
- Event: protected tag push
- Tag actor: `edge-ai-release-please[bot]`
- Actor ID: the configured Release App actor ID
- Ref: canonical `refs/tags/vMAJOR.MINOR.PATCH`
- Source: the tag commit contained in `main`
- Release: draft, non-prerelease, and targeted at the same commit
- Rulesets: one Release App creation-only bypass and one immutable ruleset with
  no bypass

An invalid tag, missing draft, moved tag, unexpected actor, or changed ruleset
stops before packaging.

### Signer revisions

Every production reusable signer is pinned to the full 40-character commit
recorded in `security/slsa/builder-policy.json`. The policy also records the
allowed caller and permission boundary for each family:

- `release-evidence`
- `application-containers`
- `wasm-oci`
- `documentation-site`

The immutable revision and every caller update together. A moving branch,
`main`, or unpinned relative reference is not accepted as a production signer.

### Package families

The signer contracts cover:

- GitHub Release source archive and dependency SBOM
- 25 application container subjects
- 14 WASM module and graph OCI subjects
- GitHub Pages documentation site and SBOM

Application and WASM signers stage every OCI subject under
`ghcr.io/microsoft/edge-ai/slsa-staging/`. The final destination may be GHCR or
an explicitly configured ACR. The registry publisher never rebuilds; it
verifies and copies the exact staging digest.

### Publication ordering

For release tags, `slsa-release-producer.yml`:

1. Authorizes the immutable release identity.
2. Runs the three protected signer workflows.
3. Prepares and occupies the exact draft release assets.
4. Verifies the release evidence.
5. Verifies and promotes OCI subjects.
6. Pauses at `production`.
7. Compares draft assets again, revalidates SLSA/SPDX evidence, and publishes.

GitHub Pages remains a separately triggered package family on `main`. Its
caller pins `pages-deploy.yml`, which verifies the site and SBOM before
deployment.

## Trust and claim boundary

The current repository proves workflow policy, artifact identity, signer
identity, digest mapping, and exact publication controls. It does not by itself
prove GitHub runner internals, control-plane administration, or cross-run
isolation.

The claim policy remains inactive until:

- Every signer and caller uses a full revision.
- The Release App and immutable tag rulesets are active and runtime-verified.
- The governance and production environments satisfy the mapped protection
  boundary.
- Every consumer-facing package has authenticated provenance and a consumer
  verifier.
- The platform-owner trust assessment is approved.
- A full release rehearsal and qualified human review are complete.

The repository does not claim SLSA Build Level 3 from signed releases alone.
`security/slsa/platform-assurance.json` maps each runtime control to the
repository evidence, external GitHub platform assurance, and qualified owner
evidence still required for a future claim.

### Included and excluded artifacts

The explicit release inventory covers the attached source archive, SPDX SBOM,
full Sigstore bundles, and DSSE sidecars. `sbom-diff.txt`, scan reports, logs,
and cache entries are evidence rather than software package subjects.

GitHub-generated source archives are outside the claim. Consumers must use the
explicitly attached `source-<tag>.tar.gz`. Deployment charts and manifests are
inputs from the repository unless a package registry distribution path is
established.

## Prepare a release

1. Merge ordinary feature and fix pull requests into `main`.
2. Review and merge the Release Please pull request.
3. Let `release-please.yml` create the draft and signed tag.
4. Inspect the `SLSA Release Producer` run.
5. Confirm release and OCI verification completed.
6. Approve the protected production deployments.

Do not use `az acr login`, `docker push`, `oras push`, a direct ADO pipeline, or
a manual draft-to-published transition.

## Configure platform controls

### Review the platform assurance map

Review `security/slsa/platform-assurance.json` before changing a release
control. The map separates fail-closed runtime checks from platform-owner
evidence and keeps `claimEnabled` set to `false`.

The producer validates the two tag rulesets, both protected environments, the
hosted-runner context, and the Release App identity before it invokes a signer.
The mapping also records GitHub platform isolation, Release App key custody,
registry ownership, and qualified human review as external evidence gates.

### Protect the release governance environment

Create the `release-governance` environment with:

- Administrator bypass disabled.
- Broad protected-branch deployment disabled.
- Exactly two custom deployment policies: `main` as a branch and `v*` as a
  tag.
- The Release App private key exposed only to the protected workflows that
  authorize release creation and signing.

### Protect the production environment

- Require at least one eligible reviewer.
- Disable self-review and administrator bypass.
- Disable broad protected-branch deployment.
- Configure exactly two custom deployment policies: `main` as a branch and
  `v*` as a tag.
- Do not expose the Release App private key to build or package steps.

Both `slsa-release-producer.yml` and `pages-deploy.yml` re-read the production
environment before publication. A missing reviewer rule, enabled administrator
bypass, or changed deployment policy stops the release or Pages job.

### Configure tag rulesets

Maintain exactly two matching release tag rulesets:

1. A creation-only `v*` ruleset whose single bypass actor is the Release App.
2. An immutable `v*` ruleset with update, deletion, and non-fast-forward rules
   and no bypass.

The producer reads ruleset and environment state at runtime. A repository
administrator must also review the complete bypass list and Actions policy
because metadata-only tokens cannot prove every control-plane permission.

### Configure registry identity

GHCR publication uses `GITHUB_TOKEN` with the protected publisher job's
`packages: write` scope. ACR publication uses federated Azure login and a
destination-scoped identity. No persistent broad registry credential is
available to application build steps.

Set `SLSA_FINAL_REGISTRY` only to:

- `ghcr.io/microsoft/edge-ai`
- One approved `<name>.azurecr.io` root

The external parameter is recorded in each OCI manifest and verified before
promotion.

## Verify released evidence

Verify release assets from an independent consumer:

```bash
# Download the exact release assets
gh release download v1.2.3 \
  --repo microsoft/edge-ai \
  --pattern 'source-v1.2.3.tar.gz*' \
  --pattern 'dep-sbom.spdx.json*' \
  --pattern 'manifest.json'

# Resolve and display the immutable source commit
SOURCE_DIGEST=$(git rev-parse v1.2.3^{commit})
printf '%s\n' "$SOURCE_DIGEST"

# Verify the source archive with the pinned signer identity
gh attestation verify source-v1.2.3.tar.gz \
  --repo microsoft/edge-ai \
  --bundle source-v1.2.3.tar.gz.sigstore.json \
  --signer-workflow \
  microsoft/edge-ai/.github/workflows/slsa-release-provenance-signer.yml \
  --signer-digest 5e1179973fca590d38a6cdf575cbb3866f810c84 \
  --source-ref refs/tags/v1.2.3 \
  --source-digest "$SOURCE_DIGEST" \
  --predicate-type 'https://slsa.dev/provenance/v1' \
  --deny-self-hosted-runners
```

Successful signature verification is necessary but not sufficient. Consumers
must also apply the repository's exact subject, source, builder, external
parameter, predicate, sidecar, and inventory policy.

`slsa-release-producer.yml` now fails before packaging if the mapped rulesets,
environment protections, hosted-runner context, or Release App identity do not
match. A passing release run proves the repository runtime controls; it does not
replace the platform-owner or qualified human assurance recorded in the map.

## Best Practices

- **Pin trust roots**: Update signer revisions, callers, policy, verification,
  and operating docs atomically.
- **Treat tags as immutable**: Do not recover by moving or recreating a release
  tag.
- **Fail on occupancy drift**: Do not overwrite existing draft or registry
  assets whose bytes or digests differ.
- **Keep signing separate**: Package jobs must not receive OIDC signing
  capability, and attestation jobs must not rebuild subjects.
- **Retain exact evidence**: Preserve full Sigstore bundles and DSSE sidecars
  for offline consumers.
- **Preserve the claim boundary**: Update runtime controls, external owner
  evidence, and the claim policy as separate reviewed decisions.

## Troubleshooting

### Common Issues

#### Signer revision mismatch

**Symptoms**: Verification or registry promotion reports that the caller and
policy signer revisions differ.

**Solutions**:

- Read the signer revision from `security/slsa/builder-policy.json`.
- Confirm each production `uses` reference contains that full SHA.
- Reject moving refs or an absent signer workflow.
- Update the policy, caller, verifier, and release documentation together.

#### Draft release inventory mismatch

**Symptoms**: The producer reports a missing, duplicate, unexpected, or changed
release asset.

**Solutions**:

- Inspect `release-assets-prepared` from the workflow run.
- Compare occupied draft assets byte-for-byte with that artifact.
- Fix the producer path rather than clobbering existing evidence.
- Rerun only while the tag and draft remain valid.

#### Protected-ref authorization failed

**Symptoms**: The producer or a signer rejects the tag event.

**Solutions**:

- Confirm the Release App actor and actor ID.
- Check `release-tags-creation-by-release-app` and
  `release-tags-immutable`.
- Confirm the tag still resolves to the reviewed commit and is contained in
  `main`.

#### Registry promotion failed

**Symptoms**: OCI verification passes but final publication cannot complete.

**Solutions**:

- Confirm the configured final registry matches all manifests.
- Verify GHCR package permissions or the ACR federated identity's registry
  permissions.
- Confirm no existing final reference points to a different digest.
- Do not fall back to a workstation or ADO credential.

#### Platform assurance failed

**Symptoms**: The producer stops in authorization because a ruleset,
environment, deployment policy, hosted-runner field, or Release App identity
does not match the mapping.

**Solutions**:

- Inspect the failed authorization step before invoking a signer or uploading
  release evidence.
- Compare the live ruleset and environment state with
  `security/slsa/platform-assurance.json`.
- Configure missing repository settings through the normal administrator
  process; do not relax the producer assertions.
- Obtain the required platform-owner and human evidence separately before
  considering a Build Level 3 claim.

### Debugging Commands

```bash
# Inspect release workflows
gh run list --workflow=release-please.yml --limit 10
gh run list --workflow=slsa-release-producer.yml --limit 10
gh run view RUN_ID --log-failed

# Inspect policy and exact signer revisions
jq '.status, .releaseIdentity, .signerFamilies' \
  security/slsa/builder-policy.json

# Inspect workflow runner and permission policy
pwsh ./scripts/security/Test-WorkflowRunner.ps1
pwsh ./scripts/security/Test-WorkflowPermissions.ps1 -RequireDenyAll

# Inspect mapped platform controls
gh api repos/microsoft/edge-ai/rulesets?targets=tag
gh api repos/microsoft/edge-ai/environments/release-governance
gh api repos/microsoft/edge-ai/environments/production

# Inspect a draft release
gh release view v1.2.3 \
  --repo microsoft/edge-ai \
  --json isDraft,isPrerelease,assets
```

## Related Documentation

- [Release Draft and Publication Workflow](./release-draft-workflow.md) -
  Maintainer operating procedure.
- [Security Scanning](./security-scanning.md) - Adjacent security and
  supply-chain controls.
- [GitHub Actions Workflows](./github-actions.md) - Repository workflow
  validation and conventions.
- [GitHub reusable workflows](https://docs.github.com/actions/sharing-automations/reusing-workflows)
- [GitHub artifact attestations](https://docs.github.com/actions/security-for-github-actions/using-artifact-attestations)
- [SLSA Build Requirements](https://slsa.dev/spec/v1.2/build-requirements)

---

<!-- markdownlint-disable MD036 -->
*🤖 Crafted with precision by ✨Copilot following brilliant human instruction,
then carefully refined by our team of discerning human reviewers.*
<!-- markdownlint-enable MD036 -->
