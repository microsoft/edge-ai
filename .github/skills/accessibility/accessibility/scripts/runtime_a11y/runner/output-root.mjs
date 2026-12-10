// Copyright (c) 2026 Microsoft Corporation. All rights reserved.
// SPDX-License-Identifier: MIT
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The harness writes every artifact beneath one git-ignored folder in the docs
// site. The repository root sits seven levels above this module.
export const DEFAULT_OUTPUT_ROOT = fileURLToPath(
  new URL('../../../../../../../docs/docusaurus/a11y-output', import.meta.url),
);

// The Python CLI resolves and validates the output root, then passes it to
// every Node child. Direct invocations fall back to the repository default.
export function resolveOutputRoot(env = process.env) {
  const configured = env.RUNTIME_A11Y_OUTPUT_ROOT;
  const defaultRoot = path.resolve(DEFAULT_OUTPUT_ROOT);
  if (typeof configured === 'string' && configured.trim()) {
    if (!path.isAbsolute(configured)) {
      throw new Error(`RUNTIME_A11Y_OUTPUT_ROOT must be absolute: ${configured}`);
    }
    const candidate = path.resolve(configured);
    const relative = path.relative(defaultRoot, candidate);
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
      return candidate;
    }
    throw new Error(
      `RUNTIME_A11Y_OUTPUT_ROOT must resolve inside ${defaultRoot}: ${candidate}`,
    );
  }
  return defaultRoot;
}

// Joins segments beneath the output root and rejects any result that escapes it.
export function resolveOutputPath(segments, env = process.env) {
  const root = resolveOutputRoot(env);
  const target = path.resolve(root, ...segments);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Output path must resolve inside ${root}: ${target}`);
  }
  return target;
}
