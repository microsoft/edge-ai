---
title: Edge AI Security Assurance Case
description: Project-level assurance argument for the Edge AI repository, reference infrastructure, applications, and delivery pipeline
author: Edge AI Team
ms.date: 2026-12-10
ms.topic: reference
keywords:
  - security assurance
  - threat model
  - trust boundaries
  - secure design
  - supply chain security
  - edge ai
estimated_reading_time: 18
---
<!-- cspell:ignore accDescr -->

## Edge AI Security Assurance Case

This document argues that the Edge AI project applies layered, reviewable controls to the software, infrastructure, delivery, and vulnerability-response paths in this repository. It does not certify a deployed environment or replace the operator's threat model, penetration test, regulatory assessment, or runtime monitoring.

The assurance claim is limited to the project surfaces represented by committed source, tests, workflows, infrastructure definitions, and public documentation. Deployment-specific networking, identity, data classification, tenant policy, and availability decisions remain the operator's responsibility.

## Contents

- [Assurance Claims](#assurance-claims)
- [System Description](#system-description)
- [Trust Boundaries](#trust-boundaries)
- [Threat Model](#threat-model)
- [Secure Design Argument](#secure-design-argument)
- [Common Weakness Countermeasures](#common-weakness-countermeasures)
- [Continuous Assurance](#continuous-assurance)
- [Residual Risks and Gaps](#residual-risks-and-gaps)
- [Vulnerability Reporting](#vulnerability-reporting)
- [References](#references)

## Assurance Claims

| Claim | Argument                                                                                                                                                              | Principal evidence                                                                                                                                    |
|-------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
| A1    | Repository contributions and release automation are subject to reviewable source control and automated validation.                                                    | `CONTRIBUTING.md`, `.github/CODEOWNERS`, `.github/workflows/pr-validation.yml`, `.github/workflows/main.yml`                                          |
| A2    | Build and dependency risks are constrained through least-privilege workflows, immutable dependency/action references, scanning, and signed release evidence.          | `.github/workflows/security-scan.yml`, `.github/workflows/codeql.yml`, `.github/workflows/release-please.yml`, `docs/build-cicd/security-scanning.md` |
| A3    | Reference applications validate identity, authorization, input, destination, and availability boundaries that they introduce.                                         | Application source and tests under `src/500-application/`, including the notification and chat services                                               |
| A4    | Cloud and edge infrastructure is declarative and uses identity, network, storage, messaging, and observability capabilities provided by the corresponding components. | Component and blueprint definitions under `src/` and `blueprints/`                                                                                    |
| A5    | Security findings have a private reporting path, defined ownership, and a response process.                                                                           | `SECURITY.md`, security workflows, and the repository issue process for non-sensitive defects                                                         |
| A6    | Known limitations are disclosed rather than presented as mitigated controls.                                                                                          | This document's residual-risk register and the existing security documentation                                                                        |

## System Description

Edge AI is a public repository of reference infrastructure, edge workloads, application code, automation, and documentation. Its principal surfaces are:

1. **Cloud infrastructure** under `src/000-cloud/` for identity, security, data, messaging, networking, registry, and AI resources.
2. **Edge infrastructure** under `src/100-edge/` for cluster, Azure IoT Operations, messaging, observability, and edge workloads.
3. **Applications** under `src/500-application/` for inference, media, telemetry, connectors, notification, and user-facing AI scenarios.
4. **Blueprints** under `blueprints/` that compose components into deployable environments.
5. **Delivery automation** under `.github/workflows/`, `.azdo/`, and `scripts/` for validation, security scanning, builds, dependency checks, release evidence, and tests.
6. **Documentation and security evidence** under `docs/`, `project-security-plans/`, and `SECURITY.md`.

The repository is not one runtime. Each blueprint and application has its own deployed trust context. The components exchange code, configuration, telemetry, inference data, model requests, chat data, identities, and build evidence across the boundaries shown below.

```mermaid
flowchart LR
    accTitle: Edge AI security data flows and trust zones
    accDescr: Contributors and operators cross into the repository and CI trust zones. Validated IaC and application artifacts flow toward cloud, edge, and registry zones. Runtime identities, device data, AI requests, and vulnerability reports cross into managed services and MSRC.
    subgraph SOURCE["Contributor and operator zone"]
        Contributor["Contributor"]
        Operator["Deployment operator"]
        Researcher["Security researcher"]
    end

    subgraph REPOSITORY["Repository trust zone"]
        Source["Source, IaC, workflows, tests"]
        Validation["PR and main validation"]
        Evidence["SBOM, attestations, scan and coverage reports"]
    end

    subgraph CLOUD["Deployment and service trust zone"]
        Azure["Azure control and data plane"]
        Agent["Agent and AI services"]
        Registry["Container registry and release services"]
    end

    subgraph EDGE["Edge trust zone"]
        Sensors["Sensors and media sources"]
        Cluster["CNCF cluster and Azure IoT Operations"]
        Apps["Reference applications"]
    end

    subgraph RESPONSE["Security response trust zone"]
        MSRC["Microsoft Security Response Center"]
    end

    Contributor -->|"pull request"| Source
    Source --> Validation
    Validation -->|"approved artifacts"| Evidence
    Evidence -->|"signed release or attested build"| Registry
    Operator -->|"deployment inputs and Azure identity"| Azure
    Source -->|"validated templates"| Azure
    Azure -->|"managed identity, RBAC, endpoints"| Cluster
    Cluster --> Apps
    Sensors -->|"MQTT, media, telemetry"| Cluster
    Apps -->|"inference and operational data"| Azure
    Apps -->|"AI requests"| Agent
    Operator -->|"session and bearer credentials"| Apps
    Researcher -->|"private vulnerability report"| MSRC
```

## Trust Boundaries

### Boundary Inventory

| Boundary                                  | Assets entering or leaving                                                          | Primary controls                                                                                                                        | Residual responsibility                                                                     |
|-------------------------------------------|-------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------|
| Contributor to repository                 | Source, configuration, workflow text, dependencies                                  | `CODEOWNERS`, test/lint gates, secret scanning, static analysis, workflow scanning                                                      | Reviewers must still assess semantic correctness and malicious intent                       |
| Repository to CI runner                   | Pull-request code and build inputs                                                  | Immutable action references, deny-all workflow permissions, per-job scopes, `persist-credentials: false`, input validation              | A runner executes the checked-in build surface within its declared authority                |
| CI to package/tool services               | Dependencies and downloaded tools                                                   | Lockfiles, checksum verification for selected tool downloads, dependency review, OSV/Grype/SBOM evidence                                | Upstream compromise remains subject to ecosystem controls                                   |
| CI to GitHub and Codecov                  | Test, scan, provenance, and coverage evidence                                       | Scoped tokens, OIDC, pinned actions, explicit job permissions                                                                           | Upload availability and report interpretation remain externally operated                    |
| Cloud to edge                             | IaC outputs, identity configuration, messaging endpoints, model and registry access | Managed identities, RBAC, component-scoped resources, TLS-capable service endpoints                                                     | Operators must configure network restrictions, tenant policy, and incident monitoring       |
| Device and network input to applications  | MQTT/event messages, HTTP requests, media, speech, webhooks                         | Schema/type checks, ACLs, destination validation, rate limits, timeouts, bounded queues or storage where implemented                    | Physical-device trust and production network segmentation remain deployment-specific        |
| User identity to application services     | Entra/Teams identity, SSO tokens, session and ticket state                          | JWT verification, issuer/audience checks, participant ACLs, one-time short-lived tickets, secure cookie/token handling where applicable | Tenant app registration, secret rotation, and identity lifecycle remain operator-controlled |
| Application to external or cloud services | AI prompts, transcripts, telemetry, webhook payloads, identity tokens               | TLS endpoints, bearer-token exchange, explicit API clients, bounded logging, secret-free managed-identity paths where supported         | Some speech and agent content egress is inherent to the selected service                    |
| Security researcher to Microsoft          | Vulnerability details, exploit evidence, affected versions                          | Private MSRC reporting and coordinated disclosure                                                                                       | Public issues must not contain untriaged vulnerability details                              |

### Boundary Diagram

```text
┌─────────────────────────────────────────────────────────────────────┐
│ Repository boundary                                                 │
│ Source · IaC · workflows · test assets · public documentation       │
│ Controls: review, lint, tests, secret scanning, code analysis       │
└───────────────────────────────┬─────────────────────────────────────┘
                                │ pinned workflows and scoped identity
┌───────────────────────────────▼─────────────────────────────────────┐
│ Build boundary                                                      │
│ GitHub-hosted runners · package managers · security/coverage tools   │
│ Controls: deny-all baseline, per-job scopes, OIDC, lockfiles         │
└───────────────┬───────────────────────────────┬─────────────────────┘
                │ release evidence              │ deployment artifacts
                ▼                               ▼
┌──────────────────────────────┐   ┌─────────────────────────────────┐
│ Cloud service boundary       │   │ Edge runtime boundary          │
│ Azure control/data plane     │   │ Cluster, AIO, apps, devices     │
│ Controls: identity and RBAC  │   │ Controls: app ACLs and ingress  │
└───────────────┬──────────────┘   └────────────────┬────────────────┘
                └──────────── runtime data ─────────┘
```

## Threat Model

This model uses STRIDE categories and records only threats for which the repository defines an applicable boundary or evidence path. Likelihood and residual-risk descriptions are qualitative project assessments, not a certification or CVSS score.

### Spoofing

| Threat                                                           | Relevant asset                        | Countermeasures                                                                                                                                | Residual risk                                                                                                                  |
|------------------------------------------------------------------|---------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------|
| A malicious or substituted action executes in CI.                | CI authority and build output         | SHA-pinned actions, action provenance/staleness checks, workflow review, checksum verification for selected downloaded tools                   | Low to medium; upstream compromise or compromised maintainer identity remains possible                                         |
| A caller presents an unauthorized identity to a web application. | User sessions and application APIs    | JWT signature verification, issuer and audience validation, Entra/Teams identity, participant ACLs, short-lived one-time SSE/WebSocket tickets | Low for covered paths; local development bypasses are explicitly deployment modes and must not be enabled in hosted production |
| A package or image is substituted in the dependency graph.       | Build inputs and runtime dependencies | Manifest lockfiles, Grype, OSV/VEX processing, dependency review, SBOM and release attestations                                                | Medium where an ecosystem or deployment uses an unlocked or operator-added dependency outside committed manifests              |

### Tampering

| Threat                                                         | Relevant asset                       | Countermeasures                                                                                                                  | Residual risk                                                                                                                             |
|----------------------------------------------------------------|--------------------------------------|----------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------|
| A contributor alters security workflows or disables a control. | Validation and security evidence     | CODEOWNERS ownership, required PR/main validation, workflow permissions and dangerous-workflow scans, actionlint/YAML validation | Low to medium; a reviewer can still approve a semantically harmful change                                                                 |
| Untrusted event data changes application control flow.         | Alert processing and session state   | Parsed JSON, severity mapping, ACL checks, session-ID validation, bounded token and timestamp validation, focused unit tests     | Medium; each application owns additional input validation and not every deployment-specific schema is represented in one central contract |
| Build or release evidence is replaced after generation.        | Release source, SBOM, and provenance | Signed tags, attestations, release artifact verification commands, immutable commit references                                   | Low for generated release evidence, subject to GitHub and key/identity controls                                                           |

### Repudiation

| Threat                                                                | Relevant asset                                           | Countermeasures                                                                                                                                            | Residual risk                                                                            |
|-----------------------------------------------------------------------|----------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------|
| A source or security-configuration change lacks attributable history. | Repository and review state                              | Git history, pull-request records, CODEOWNERS, release notes, scan and test artifacts                                                                      | Low for the repository; deployed environment audit retention remains operator-controlled |
| A runtime action cannot be reconstructed.                             | Session, messaging, deployment, and vulnerability events | Application logs, GitHub/Azure audit systems, release and security evidence; sensitive voice transcript logging is disabled by default in the chat service | Medium where operators do not centralize or retain platform logs                         |

### Information Disclosure

| Threat                                               | Relevant asset                                           | Countermeasures                                                                                                                                                | Residual risk                                                                                   |
|------------------------------------------------------|----------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
| A secret is committed, printed, or uploaded.         | Credentials and tokens                                   | Gitleaks, Secretlint, least-privilege workflow permissions, `persist-credentials: false`, OIDC, managed-identity paths, log sanitization, private MSRC process | Low to medium; no scanner can prove that every secret-shaped or encoded value is detected       |
| Bearer tokens appear in URLs or access logs.         | Teams/agent authentication                               | Opaque one-time tickets for SSE and WebSocket boundaries; bearer tokens remain in authorization headers for normal HTTP calls                                  | Low for ticket-covered paths; operator logs and proxies still require access control            |
| Operational or AI content reaches an unintended log. | Chat transcripts, speech, alert details, model responses | Bounded/sanitized logging, Voice Live raw transcript debug disabled by default, public documentation of data-flow boundaries                                   | Medium; speech and agent content intentionally egress to configured Microsoft service endpoints |

### Denial of Service

| Threat                                                                | Relevant asset                             | Countermeasures                                                                                                                                  | Residual risk                                                                          |
|-----------------------------------------------------------------------|--------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------|
| Repeated API requests exhaust an application or downstream service.   | Application availability                   | Express rate limits, bounded retries, one-time ticket maps with TTL eviction, heartbeat and shutdown bounds, workflow concurrency                | Medium; quotas, autoscaling, WAF, and upstream service limits are deployment decisions |
| A malicious dependency, test, workflow, or scan exhausts CI capacity. | Hosted-runner availability and PR feedback | Matrix scoping, soft-fail only for documented advisory surfaces, timeouts on selected tools, concurrency controls, required aggregate validation | Medium; CI usage remains subject to GitHub platform limits                             |

### Elevation of Privilege

| Threat                                                              | Relevant asset                     | Countermeasures                                                                                                                                                                                      | Residual risk                                                                                         |
|---------------------------------------------------------------------|------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------|
| A workflow token performs an action outside the job's purpose.      | GitHub token authority             | Top-level `permissions: {}`, explicit least-privilege per-job scopes, permissions validator, no persisted checkout credentials                                                                       | Low for repository-configured scopes; compromised Actions still execute with the granted job scopes   |
| A user reads or mutates another user's session.                     | Session state and AI conversations | Participant ACL checks on session routes and streaming ticket minting; audience/issuer/token verification                                                                                            | Low for covered paths, with integration tests as the continuing evidence mechanism                    |
| Local development bypasses become effective in a hosted deployment. | Authentication boundary            | Hosted runtime detection blocks `SKIP_AUTH`; explicit standalone mode remains a visible operator choice; hosted startup validation requires Teams settings unless bypass is intentionally configured | Medium where an operator deliberately sets standalone authentication in a production-like environment |

## Secure Design Argument

The following security principles support the assurance claim:

1. **Least privilege.** Workflows receive only job-level permissions. Deployed services use managed identities and RBAC where the components define them; release and security jobs separate read, security-event, OIDC, and write scopes.
2. **Fail closed at security boundaries.** JWT verification failures, invalid SSE/WebSocket tickets, invalid session participation, malformed inputs, and scanner errors produce explicit failure behavior rather than a success-shaped fallback.
3. **Complete mediation.** Session routes call authorization helpers, streaming tickets bind to a path or session, and webhook destinations are validated before dispatch.
4. **Minimize attack surface.** Reference applications expose limited routes and the notification service rejects private/internal webhook destinations. CI only activates selected reusable jobs for the changed surface when the repository defines a change detector.
5. **Defense in depth.** Dependency, static, secret, workflow, fuzz, container, IaC, lint, and test controls inspect different failure classes. No single scanner is treated as sufficient.
6. **Secure defaults and explicit exceptions.** Hosted authentication is required unless an operator explicitly selects a bypass mode. Raw voice-transcript logging is disabled by default. Security-scanning soft-fail paths are limited and documented.
7. **Continuous assurance.** Tests, scanning, coverage uploads, SBOMs, provenance, and workflow validators rerun in CI. The repository's public coverage and OpenSSF records expose current gaps rather than converting them into implicit acceptance.

## Common Weakness Countermeasures

| Weakness class                         | Edge AI countermeasures                                                                                                                                     | Evidence                                                                                                                                                                                                   |
|----------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Vulnerable or substituted dependencies | Dependency review, Dependabot, OSV/VEX detection, Grype, committed lockfiles, digest-pinned images and Actions where configured, release SBOM               | `.github/dependabot.yml`, `docs/build-cicd/security-scanning.md`, `.github/workflows/security-scan.yml`, `.github/workflows/release-please.yml`                                                            |
| Credential and secret exposure         | Gitleaks and Secretlint, OIDC for selected uploads, managed-identity deployment patterns, no persisted checkout credentials, log sanitization               | `.github/workflows/security-scan.yml`, `.github/instructions/workflow-permissions.instructions.md`, `src/500-application/516-chat-with-your-factory/services/chat-with-your-factory/src/shared/logging.ts` |
| Broken access control                  | JWT verification, issuer/audience checks, participant authorization, ticket binding and single use                                                          | `src/500-application/516-chat-with-your-factory/services/chat-with-your-factory/src/server/authMiddleware.ts`, `aclHelper.ts`, `sseTicketStore.ts`, `wsTicketStore.ts`                                     |
| Server-side request forgery            | HTTPS-only webhook validation with private/internal hostname rejection; service destinations are configured rather than derived from untrusted alert fields | `src/500-application/513-tiered-notification-service/src/functions/processAlerts.js`                                                                                                                       |
| Unsafe workflow input interpolation    | Dedicated dangerous-workflow scanning and controlled environment-variable transport                                                                         | `scripts/security/Test-DangerousWorkflow.ps1`, `.github/workflows/dangerous-workflow-scan.yml`, `.github/workflows/pr-validation.yml`                                                                      |
| Excessive workflow privilege           | Deny-all workflow baseline, minimum job permissions, validator tests, persisted credentials disabled                                                        | `.github/instructions/workflow-permissions.instructions.md`, `scripts/security/Test-WorkflowPermissions.ps1`                                                                                               |
| Injection and insecure code patterns   | CodeQL across JavaScript/TypeScript, Python, C#, and Rust; language lint and tests                                                                          | `.github/workflows/codeql.yml`, `.github/workflows/code-quality-lint.yml`, application and script tests                                                                                                    |
| Resource exhaustion                    | Application rate limits, request/response caps in selected clients, one-time ticket TTLs and eviction, retry limits, CI concurrency controls                | Chat application server and ticket stores, `.github/workflows/pr-validation.yml` concurrency                                                                                                               |
| Unverified releases                    | Signed tags, source provenance, SBOM generation and attestation, documented verification commands                                                           | `.github/workflows/release-please.yml` and release output                                                                                                                                                  |

## Continuous Assurance

Assurance evidence is produced continuously at different layers:

- PR validation detects changed surfaces and runs applicable lint, tests, security, IaC, workflow, and documentation checks.
- Main-branch CI reruns required validations and publishes Rust, fuzz, JavaScript, and PowerShell coverage where the corresponding workflow is configured.
- CodeQL, Gitleaks, Secretlint, Grype, Checkov, dependency auditing, OSV/VEX processing, dangerous-workflow analysis, workflow permission validation, and fuzzing inspect different risk surfaces.
- Release automation produces signed tags, SBOMs, provenance attestations, and verification material.
- Coverage is an evidence metric, not a substitute for test quality. The `80%` OpenSSF Silver criterion remains a project-wide statement-coverage target; patch coverage alone does not satisfy it.

### Required Evidence Maintenance

When a component changes a trust boundary, security control, identity path, network destination, credential source, logging behavior, or externally consumed artifact, the change should update:

1. The affected tests and CI evidence.
2. Component documentation and threat/restriction claims.
3. This assurance argument when the project-level claim, residual risk, or trust boundary changes.
4. `SECURITY.md` only through an authorized, standards-aligned update to the vulnerability-reporting process.

## Residual Risks and Gaps

| Gap                                                                 | Current state                                                                                                                                                                      | Required treatment                                                                                                                                                                |
|---------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Project statement coverage is below the OpenSSF Silver target.      | The public pre-remediation baseline is 48.49% (4,153 of 8,563 lines). Expanded JavaScript and Pester uploads can increase the honest denominator.                                  | Add behavior-focused tests, upload all represented source reports, and refresh the public count only after main-branch CI completes. Do not use exclusions to improve the figure. |
| Deployment security depends on operator configuration.              | This repository defines reference networking, identity, and service components but cannot prove a consumer's deployed policy, secret rotation, tenant restrictions, or monitoring. | Operators must assess and enforce environment-specific controls before production use.                                                                                            |
| Some runtime state is in-memory.                                    | Notification deduplication/digest state and chat ticket/session state can be lost on restart or remain instance-local.                                                             | Treat affected behavior as best-effort unless a deployment adds durable shared state.                                                                                             |
| AI, speech, and agent content may leave the local boundary.         | Selected services send prompts, transcripts, and responses to configured Microsoft services.                                                                                       | Apply data classification, consent, retention, region, and access policy before production use.                                                                                   |
| No repository-level penetration-test attestation is claimed.        | CI and automated scans provide continuous evidence, not an independent exploit assessment.                                                                                         | Deployers should commission an independent assessment when required by risk or policy.                                                                                            |
| Best Practices badge administration is external to this repository. | A merged assurance-case URL must be entered into the project record.                                                                                                               | After merge, update the public `assurance_case` response and verify the criterion state.                                                                                          |

## Vulnerability Reporting

Do not report suspected vulnerabilities through public GitHub issues.

Follow [SECURITY.md](https://github.com/microsoft/edge-ai/blob/main/SECURITY.md) and report security vulnerabilities privately to the [Microsoft Security Response Center](https://msrc.microsoft.com/create-report). If sign-in is not practical, use `secure@microsoft.com` and encrypt the report with the PGP key linked from `SECURITY.md` when possible. Include the affected path, commit or tag, configuration, reproduction steps, proof of concept if available, and expected impact.

The Microsoft reporting process targets an initial acknowledgment within 24 hours. Use public issues only for non-sensitive defects and enhancements.

## References

- [Microsoft security vulnerability reporting policy](https://github.com/microsoft/edge-ai/blob/main/SECURITY.md)
- [Security scanning and supply-chain evidence](../build-cicd/security-scanning.md)
- [Testing and validation policy](../contributing/testing-validation.md)
- [OpenSSF Best Practices criteria](https://www.bestpractices.dev/en/criteria)
- [OpenSSF Edge AI project record](https://www.bestpractices.dev/projects/11532)

<!-- markdownlint-disable MD036 -->
*🤖 Crafted with precision by ✨Copilot following brilliant human instruction, then carefully refined by our team of discerning human reviewers.*
<!-- markdownlint-enable MD036 -->
