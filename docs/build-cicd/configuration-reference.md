---
title: Configuration reference
description: Reference guide for build and CI/CD configuration files used in the Edge AI Accelerator project
author: Edge AI Team
ms.date: 2025-06-06
ms.topic: reference
keywords:
  - configuration
  - ci/cd
  - build settings
  - yaml
  - json
  - reference
  - linting
  - validation
estimated_reading_time: 4
---

## Configuration Reference

Complete reference for all configuration files used in the Edge AI Accelerator project's build and CI/CD processes.

## In this guide

- [CI/CD pipeline configuration](#cicd-pipeline-configuration)
- [Code quality and linting](#code-quality-and-linting)
- [Security and compliance](#security-and-compliance)
- [Build and deployment tools](#build-and-deployment-tools)
- [Documentation generation](#documentation-generation)

## CI/CD pipeline configuration

### Azure DevOps pipelines

| File                                     | Purpose                                                               | Location           |
|------------------------------------------|-----------------------------------------------------------------------|--------------------|
| [`azure-pipelines.yml`][azure-pipelines] | Main Azure DevOps pipeline definition                                 | Repository root    |
| [Template files][azdo-templates]         | Reusable pipeline templates for validation, deployment, and utilities | `.azdo/templates/` |

**Key templates**:

- [`matrix-folder-check-template.yml`][matrix-template] - Dynamic component detection
- [`application-build-template.yaml`][application-build-template] - Multi-language application build orchestration
- [`cluster-test-terraform-template.yml`][terraform-test] - Terraform validation
- [`docs-check-bicep-template.yml`][bicep-docs] - Bicep documentation validation
- [`docs-validation-template.yml`][docs-validation-template] - Comprehensive documentation validation
- [`checkov-template.yml`][checkov-template] - Security scanning
- Dedicated lint templates - Code quality validation (shell, YAML, Terraform, Bicep, Python, PowerShell, docs, security)
- [`aio-version-checker-template.yml`][aio-version-template] - Azure IoT Operations version validation
- [`resource-provider-pwsh-tests-template.yml`][resource-provider-template] - Azure resource provider tests
- [`wiki-update-template.yml`][wiki-update-template] - Documentation synchronization

### GitHub Actions workflows

| File                                | Purpose                             | Location             |
|-------------------------------------|-------------------------------------|----------------------|
| [Workflow files][github-workflows]  | GitHub Actions workflow definitions | `.github/workflows/` |
| [Composite actions][github-actions] | Reusable action components          | `.github/actions/`   |

**Key workflows**:

- [`cluster-test-terraform.yml`][gh-terraform] - Terraform component testing
- [`docs-check-terraform.yml`][gh-terraform-docs] - Terraform documentation validation
- [`docs-check-bicep.yml`][gh-bicep-docs] - Bicep documentation validation
- [`aio-version-checker.yml`][gh-aio-version] - Azure IoT Operations version validation

## Code quality and linting

### Dedicated lint templates

Code quality validation is handled through individual Azure DevOps lint templates in `.azdo/templates/`:

- **Shell linting** (ShellCheck, shell formatting)
- **YAML linting** (yamllint validation)
- **Terraform linting** (TFLint, terraform fmt)
- **Bicep linting** (Bicep linter, PSRule)
- **Python linting** (Ruff)
- **PowerShell linting** (PSScriptAnalyzer)
- **Documentation linting** (markdownlint, cspell)
- **Code quality linting** (ESLint, general formatting)
- **Security scanning** (GitLeaks, Grype, SecretLint, dependency audits)

### Language-specific linting

| File                                           | Purpose                          | Location        |
|------------------------------------------------|----------------------------------|-----------------|
| [`PSScriptAnalyzerSettings.psd1`][ps-settings] | PowerShell script analysis rules | Repository root |
| [`.cspell.json`][cspell-config]                | Spell checking configuration     | Repository root |

## Security and compliance

### Security scanning

| File                                                  | Purpose                                               | Documentation                             |
|-------------------------------------------------------|-------------------------------------------------------|-------------------------------------------|
| [`.checkov.yml`][checkov-config]                      | Checkov security scanning configuration               | [Security Scanning Guide][security-guide] |
| [`Invoke-ContainerSecurityScan.ps1`][container-scan]  | Container image vulnerability scanning with Grype     | [Security Scanning Guide][security-guide] |
| [`Invoke-SecurityGate.ps1`][security-gate]            | Centralized security gate enforcement                 | [Security Scanning Guide][security-guide] |
| [`Invoke-SecurityReportCompression.ps1`][report-comp] | Security report compression and artifact optimization | [Security Scanning Guide][security-guide] |
| Security templates                                    | Azure DevOps security validation templates            | [Template Documentation][template-docs]   |

### Compliance validation

| File                          | Purpose                                 | Location           |
|-------------------------------|-----------------------------------------|--------------------|
| Variable compliance templates | Terraform and Bicep variable validation | `.azdo/templates/` |
| Resource provider tests       | PowerShell-based compliance testing     | `.azdo/templates/` |

## Build and deployment tools

### Infrastructure as Code

| File                                    | Purpose                                   | Location        |
|-----------------------------------------|-------------------------------------------|-----------------|
| [`bicepconfig.json`][bicep-config]      | Bicep CLI configuration and linting rules | Repository root |
| [`.terraform-docs.yml`][tf-docs-config] | Terraform documentation generation        | Repository root |

### Package management

| File                               | Purpose                               | Location        |
|------------------------------------|---------------------------------------|-----------------|
| [`package.json`][package-json]     | Node.js dependencies and npm scripts  | Repository root |
| [`requirements.txt`][requirements] | Python dependencies for build scripts | Repository root |
| [`Cargo.toml`][cargo-config]       | Rust dependencies (if applicable)     | Repository root |

## Documentation generation

### Configuration files

| File                    | Purpose                                  | Documentation                        |
|-------------------------|------------------------------------------|--------------------------------------|
| `docsify-url-config.js` | Docsify documentation site configuration | [Build Scripts Guide][build-scripts] |

### Build automation

| File                        | Purpose                                           | Location   |
|-----------------------------|---------------------------------------------------|------------|
| Documentation build scripts | Automated documentation generation and validation | `scripts/` |
| Sidebar generation scripts  | Dynamic navigation generation                     | `scripts/` |

## Usage patterns

### Local development

Most configuration files support local development workflows:

```bash
# Run linters locally
npm run tflint-fix-all

# Validate Bicep templates
az bicep build --file template.bicep

# Generate Terraform docs
terraform-docs markdown table . > README.md
```

### CI/CD integration

Configuration files are automatically used by:

- **Azure DevOps**: Reads `azure-pipelines.yml` and template files
- **GitHub Actions**: Uses workflow files and composite actions
- **Dedicated lint templates**: Run individual linting and code quality checks
- **Checkov**: Applies `.checkov.yml` security policies

## Related documentation

- [Build Scripts Guide][build-scripts] - Automated build processes
- [CI/CD Best Practices][best-practices] - Implementation guidelines
- [Security Scanning Guide][security-guide] - Security validation processes
- [Azure DevOps Guide][azure-devops-guide] - Azure pipeline documentation
- [GitHub Actions Guide][github-actions-guide] - GitHub workflow documentation

<!-- Reference Links -->
[azure-pipelines]: https://github.com/microsoft/edge-ai/blob/main/azure-pipelines.yml
[azdo-templates]: https://github.com/microsoft/edge-ai/tree/main/.azdo/templates
[matrix-template]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/matrix-folder-check-template.yml
[application-build-template]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/application-build-template.yaml
[terraform-test]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/cluster-test-terraform-template.yml
[bicep-docs]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/docs-check-bicep-template.yml
[docs-validation-template]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/docs-validation-template.yml
[checkov-template]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/checkov-template.yml
[aio-version-template]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/aio-version-checker-template.yml
[resource-provider-template]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/resource-provider-pwsh-tests-template.yml
[wiki-update-template]: https://github.com/microsoft/edge-ai/blob/main/.azdo/templates/wiki-update-template.yml
[github-workflows]: https://github.com/microsoft/edge-ai/tree/main/.github/workflows
[github-actions]: https://github.com/microsoft/edge-ai/tree/main/.github/actions
[gh-terraform]: https://github.com/microsoft/edge-ai/blob/main/.github/workflows/cluster-test-terraform.yml
[gh-terraform-docs]: https://github.com/microsoft/edge-ai/blob/main/.github/workflows/docs-check-terraform.yml
[gh-bicep-docs]: https://github.com/microsoft/edge-ai/blob/main/.github/workflows/docs-check-bicep.yml
[gh-aio-version]: https://github.com/microsoft/edge-ai/blob/main/.github/workflows/aio-version-checker.yml
[ps-settings]: https://github.com/microsoft/edge-ai/blob/main/PSScriptAnalyzerSettings.psd1
[cspell-config]: https://github.com/microsoft/edge-ai/blob/main/.cspell.json
[checkov-config]: https://github.com/microsoft/edge-ai/blob/main/.checkov.yml
[container-scan]: https://github.com/microsoft/edge-ai/blob/main/scripts/security/Invoke-ContainerSecurityScan.ps1
[security-gate]: https://github.com/microsoft/edge-ai/blob/main/scripts/security/Invoke-SecurityGate.ps1
[report-comp]: https://github.com/microsoft/edge-ai/blob/main/scripts/security/Invoke-SecurityReportCompression.ps1
[bicep-config]: https://github.com/microsoft/edge-ai/blob/main/bicepconfig.json
[tf-docs-config]: https://github.com/microsoft/edge-ai/blob/main/.terraform-docs.yml
[package-json]: https://github.com/microsoft/edge-ai/blob/main/package.json
[requirements]: https://github.com/microsoft/edge-ai/blob/main/requirements.txt
[cargo-config]: https://github.com/microsoft/edge-ai/tree/main/src/500-application
[build-scripts]: build-scripts.md
[best-practices]: ci-cd-best-practices.md
[security-guide]: security-scanning.md
[template-docs]: ./templates/README.md
[azure-devops-guide]: azure-devops.md
[github-actions-guide]: github-actions.md

---

<!-- markdownlint-disable MD036 -->
*🤖 Crafted with precision by ✨Copilot following brilliant human instruction,
then carefully refined by our team of discerning human reviewers.*
<!-- markdownlint-enable MD036 -->
