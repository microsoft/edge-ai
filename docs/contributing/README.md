---
title: Contributing to Edge AI
description: Guidelines and resources for contributing code, infrastructure, tests, and documentation to Edge AI
author: Edge AI Team
ms.date: 2026-12-10
ms.topic: overview
---

This directory contains guidelines and information for contributing to the project.

## Overview

Learn how to contribute effectively to the project, including coding standards, review processes, and community guidelines.

## Contents

The following guides are available to help you contribute:

- [Development Environment](development-environment.md) - Setting up your dev environment
- [Coding Conventions](coding-conventions.md) - Code style and standards
- [Documentation Development](documentation-development.md) - Contributing to docs
- [Testing & Validation](testing-validation.md) - Testing guidelines
- [AI-Assisted Engineering](ai-assisted-engineering.md) - Using AI tools effectively

## Accessibility

Run the documentation accessibility gates before submitting site or content
changes:

```bash
npm run validate:docs
npm run docs:build
npm run ci:docs:test:e2e
```

Use the HVE Core plugin for the accessibility planner, reviewer, and
surface-inventory agents. Edge AI does not copy those authoring agents into
this repository. Report site barriers with the
[accessibility issue form](https://github.com/microsoft/edge-ai/issues/new?template=accessibility.yml).
See the [accessibility statement](../accessibility.md) for the current scope
and evidence.

## Getting Started

1. Read the contribution guidelines
2. Set up your development environment
3. Find an issue to work on
4. Submit your contribution

## Code of Conduct

All contributors are expected to follow the project's code of conduct.
