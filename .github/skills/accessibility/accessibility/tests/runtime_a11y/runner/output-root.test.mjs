// Copyright (c) 2026 Microsoft Corporation. All rights reserved.
// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { retainScreenReaderTranscript } from '../../../scripts/runtime_a11y/runner/transcript.mjs';
import { DEFAULT_OUTPUT_ROOT } from '../../../scripts/runtime_a11y/runner/output-root.mjs';

function tempOutputRoot(prefix) {
  mkdirSync(DEFAULT_OUTPUT_ROOT, { recursive: true });
  return mkdtempSync(path.join(DEFAULT_OUTPUT_ROOT, prefix));
}

test('retained transcripts are written beneath the configured output root', () => {
  const outputRoot = tempOutputRoot('transcript-');
  try {
    const record = retainScreenReaderTranscript(['heading, Title'], { surfaceId: 'home', state: 'default' }, {
      RUNTIME_A11Y_RETAIN_SR_TRANSCRIPT: '1',
      RUNTIME_A11Y_OUTPUT_ROOT: outputRoot,
    });

    assert.equal(record.retained, true);
    const written = path.resolve(outputRoot, record.path);
    assert.ok(written.startsWith(path.join(outputRoot, 'transcripts')));
    assert.ok(existsSync(written));
  } finally {
    rmSync(outputRoot, { recursive: true, force: true });
  }
});

test('probe trace artifacts are written beneath the configured output root', async () => {
  const { resolveTraceDirectory } = await import('../../../scripts/runtime_a11y/runner/_shared.mjs');
  const outputRoot = tempOutputRoot('trace-');
  try {
    const directory = resolveTraceDirectory('probe-axe', 'home', 'default', {
      RUNTIME_A11Y_OUTPUT_ROOT: outputRoot,
    });

    assert.equal(directory, path.join(outputRoot, 'traces', 'probe-axe', 'home', 'default'));
  } finally {
    rmSync(outputRoot, { recursive: true, force: true });
  }
});

test('output paths that escape the output root are rejected', async () => {
  const { resolveOutputPath } = await import('../../../scripts/runtime_a11y/runner/output-root.mjs');
  const configuredRoot = tempOutputRoot('paths-');
  const env = { RUNTIME_A11Y_OUTPUT_ROOT: configuredRoot };

  try {
    assert.throws(() => resolveOutputPath(['..', 'escape.json'], env), /must resolve inside/);
    assert.throws(() => resolveOutputPath([], env), /must resolve inside/);
    assert.equal(
      resolveOutputPath(['traces', 'x'], env),
      path.join(env.RUNTIME_A11Y_OUTPUT_ROOT, 'traces', 'x'),
    );
  } finally {
    rmSync(configuredRoot, { recursive: true, force: true });
  }
});

test('configured output roots outside the repository output root are rejected', async () => {
  const { resolveOutputPath } = await import('../../../scripts/runtime_a11y/runner/output-root.mjs');
  assert.throws(
    () => resolveOutputPath(['traces'], { RUNTIME_A11Y_OUTPUT_ROOT: path.resolve('C:\\outside') }),
    /must resolve inside/,
  );
  assert.throws(
    () => resolveOutputPath(['traces'], { RUNTIME_A11Y_OUTPUT_ROOT: 'relative/path' }),
    /must be absolute/,
  );
});
