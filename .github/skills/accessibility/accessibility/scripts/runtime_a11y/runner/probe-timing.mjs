// Copyright (c) 2026 Microsoft Corporation. All rights reserved.
// SPDX-License-Identifier: MIT
import { emitProbeResult, runProbeWithPage } from './_shared.mjs';

export function parseRefreshDirective(content) {
  const value = String(content || '').trim();
  const delay = /^(\d+(?:\.\d+)?)\s*(?:;|$)/.exec(value);
  return {
    numericTimeout: delay ? Number(delay[1]) : null,
    redirects: /;\s*(?:url\s*=\s*)?\S+/i.test(value),
  };
}

export async function runProbe() {
  const payload = await runProbeWithPage(async ({ page, surface, state, targetUrl }) => {
    const snapshot = await page.evaluate(() => {
      const refresh = document.querySelector('meta[http-equiv="refresh"]');
      return refresh ? refresh.getAttribute('content') || '' : '';
    });

    const parsed = parseRefreshDirective(snapshot);
    const hasLimit = parsed.numericTimeout !== null || parsed.redirects;

    return {
      probeId: 'probe-timing',
      runAt: new Date().toISOString(),
      baseUrl: targetUrl,
      results: [
        {
          criterionId: '2.2.1',
          framework: 'wcag-22',
          surfaceId: surface?.id || 'unknown',
          state,
          status: snapshot ? (hasLimit ? 'fail' : 'candidate') : 'not-applicable',
          method: 'runtime-automation',
          evidence: `2.2.1 refresh timeout=${parsed.numericTimeout ?? 'none'} redirect=${parsed.redirects}`,
          severity: 'moderate',
        },
      ],
    };
  });

  emitProbeResult(payload);
}
