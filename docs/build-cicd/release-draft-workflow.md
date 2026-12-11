---
title: Release Draft and Publication Workflow
description: Draft release creation, supply-chain verification, production approval, and publication using the Release Please workflow
author: Edge AI Team
ms.date: 2026-12-10
ms.topic: how-to-guide
keywords:
  - release
  - github actions
  - draft release
  - automation
  - changelog
  - version
  - semi-automated
  - quality control
estimated_reading_time: 8
---

## Release Draft and Publication Workflow

When a Release Please pull request merges to `main`, GitHub Actions creates a draft release, signs the tag, generates and attests release evidence, verifies the artifact inventory, and waits for production approval before publication.

## Quick Reference

| Stage               | Action                                                | Automation | Manual Review        |
|---------------------|-------------------------------------------------------|------------|----------------------|
| **Release PR**      | Propose version and changelog                         | ✓ Auto     | ✓ Review and merge   |
| **Draft Creation**  | Create tag, draft release, and signed source evidence | ✓ Auto     |                      |
| **Integrity Check** | Verify exact assets, attestations, source, and runner | ✓ Auto     |                      |
| **Production Gate** | Require the protected `production` environment        |            | ✓ Approve deployment |
| **Publishing**      | Make the verified release public                      | ✓ Auto     |                      |

**Workflow**: Release PR merged → Draft and evidence created → Integrity verified → Production approved → Release published

**Rationale**: Automation produces and verifies repeatable release evidence; reviewers control the production deployment.

## Workflow Mechanics

**Trigger**: Push to `main` after a Release Please pull request merge, or a manual workflow run from `main`

**Automation Steps**:

| Step                | Process                                                      | Result                                             |
|---------------------|--------------------------------------------------------------|----------------------------------------------------|
| **Version**         | Release Please derives the version from Conventional Commits | Version, tag, changelog, and draft release         |
| **Tag signing**     | Dedicated OIDC job signs and verifies the annotated tag      | Gitsign evidence bound to the release workflow     |
| **SBOM**            | Syft generates SPDX 2.3 JSON from the checked-out tag        | Dependency SBOM and full Sigstore bundle           |
| **Provenance**      | Separate OIDC job attests the attached source tarball        | SLSA provenance and full Sigstore bundle           |
| **Integrity**       | Reusable verifier checks the exact assets and certificates   | Draft cannot publish with missing or weak evidence |
| **Production gate** | Protected environment pauses publication                     | Human approval before public release               |

**Version Formats**: Release Please chooses the version and creates tags in the `vX.Y.Z` form.

**Changelog Format** (Keep a Changelog):

```markdown
## [1.2.3] - 2025-11-15
### Added
- Feature X
### Fixed
- Bug Y
```

Workflow location: `.github/workflows/release-please.yml`

## Maintainer Actions

### 1. Verify the draft and run

- Open the **Release Please** run created by the merge to `main`.
- Confirm the tag, artifact generation, evidence publication, and reusable integrity jobs succeeded.
- Inspect the draft with `gh release list` and `gh release view <tag>`.

### 2. Review the evidence

- Confirm the version and changelog match the release PR.
- Confirm all five expected release assets are present: the source tarball and bundle, the SPDX SBOM and bundle, and `sbom-diff.txt`.
- Confirm the **Verification** appendix includes the tag, workflow identity, source digest, hosted-runner policy, and predicate type checks.
- Add release-specific context only after the automated evidence is complete.

### 3. Approve production

- Review the waiting `publish-release` deployment in the `production` environment.
- Approve only when the reusable integrity workflow succeeded.
- The workflow publishes the release after approval; do not manually flip the draft to public.

## Configuration

**CHANGELOG.md Format** (Keep a Changelog):

```markdown
## [1.2.3] - 2025-11-15
### Added
- Feature X
### Changed
- Updated Y
### Fixed
- Bug Z
### Security
- CVE fix
```

**Versioning**: Semantic versioning (X.Y.Z) with optional pre-release suffixes (`-rc.1`, `-alpha.1`, `-beta.1`)

**Workflow**: `.github/workflows/release-please.yml`. Release operations use the installed GitHub App token; OIDC signing jobs receive only the signing and attestation permissions they need.

## Best Practices

**Changelog Maintenance**:

- Update `[Unreleased]` section as features merge
- Move to versioned section before release
- Include issue/PR references

**Pre-release Workflow**:

- Let release-please determine and label prereleases from the configured release strategy.
- Verify `gh release view <tag> --json isPrerelease` before approval.
- Do not create a parallel manual release branch or release object when the automated draft already exists.

**Release Review Checklist**:

- [ ] Version follows semver, tag matches
- [ ] All changes documented, breaking changes highlighted
- [ ] Tests passing, security scans complete
- [ ] Exact release assets verified
- [ ] `production` deployment approved
- [ ] Team notified

**Asset Naming**: Keep the verifier's fixed inventory names: `source-<tag>.tar.gz`, `dep-sbom.spdx.json`, their `.intoto.jsonl` bundles, and `sbom-diff.txt`.

**Supply-Chain Boundary**: The current release inventory covers the attached source tarball and SPDX dependency SBOM. Binaries, container images, and unsigned `.slsa-bundles` JSON are not release-covered until the producer, attestation, inventory, and consumer verifier are implemented for each artifact.

## Troubleshooting

### Common Issues

#### The workflow did not run

**Symptoms**: A merged Release Please pull request has no Release Please run or draft release.

**Solutions**:

- Verify the pull request merged into `main`.
- Confirm `.github/workflows/release-please.yml` exists on `main`.
- Inspect failed or skipped runs with `gh run list --workflow=release-please.yml`.

#### The integrity gate failed

**Symptoms**: The `publish-release` job does not run, or the reusable integrity job reports a missing asset, invalid bundle, or identity mismatch.

**Solutions**:

- Inspect the `check-binary-integrity.yml` job logs from the Release Please run.
- Confirm the exact five-asset draft inventory is present.
- Confirm the full Sigstore bundle contains certificate material; an extracted DSSE envelope is not sufficient.
- Confirm the signer workflow, OIDC issuer, `refs/heads/main`, source digest, and `github-hosted` runner checks match.
- Fix the evidence and rerun from `main`; do not publish the draft manually.

#### The release waits indefinitely for production

**Symptoms**: Evidence verification passed, but `publish-release` remains in the waiting state.

**Solutions**:

- Verify the `production` environment has at least one eligible reviewer.
- Verify administrator bypass is disabled and `main` is an allowed deployment branch.
- Approve the deployment only after the integrity job succeeds.

#### The expected tag is unsigned or movable

**Symptoms**: Gitsign verification fails, or the release tag changes after the draft was created.

**Solutions**:

- Run the signed-tag verification command below.
- Confirm the Release Please GitHub App is allowed to create the tag but cannot update or delete it.
- Configure the `v*` tag ruleset described in the [release workflow owner actions](./release-workflow.md#required-platform-owner-actions).

### Debugging Commands

```bash
# Check release workflow status
gh run list --workflow=release-please.yml --limit 10
gh run view [RUN_ID] --log-failed

# Inspect draft and published releases
gh release list
gh release view v1.2.3 --json isDraft,isPrerelease

# Verify a downloaded release asset
gh attestation verify source-v1.2.3.tar.gz \
  --repo microsoft/edge-ai \
  --bundle source-v1.2.3.tar.gz.intoto.jsonl \
  --deny-self-hosted-runners \
  --source-ref refs/heads/main
```

## Related Documentation

- [Release Workflow Overview](./release-workflow.md) - Complete dual-branch release process
- [GitHub Actions Guide](./github-actions.md) - Workflow configuration and best practices
- [Branch Strategy](./branch-strategy.md) - Branch protection and workflow policies
- [Troubleshooting Builds](./troubleshooting-builds.md) - Common build and CI issues
- [GitHub Releases Documentation](https://docs.github.com/en/repositories/releasing-projects-on-github) - Official GitHub release features

---

<!-- markdownlint-disable MD036 -->
*🤖 Crafted with precision by ✨Copilot following brilliant human instruction,
then carefully refined by our team of discerning human reviewers.*
<!-- markdownlint-enable MD036 -->
