// Copyright (c) 2026 Microsoft Corporation. All rights reserved.
// SPDX-License-Identifier: MIT
import { emitProbeResult, runProbeWithPage } from './_shared.mjs';

export function viewportBlocksZoom(content) {
  const lower = String(content || '').toLowerCase();
  const userScalableNo = /user-scalable\s*=\s*(?:0|no)\b/i.test(lower);
  const maxScaleBelowOne = /maximum-scale\s*=\s*([0-9.]+)/i.exec(lower);
  return userScalableNo || Boolean(
    maxScaleBelowOne && Number(maxScaleBelowOne[1]) <= 1,
  );
}

export async function runProbe() {
  const payload = await runProbeWithPage(async ({ page, surface, state, targetUrl }) => {
    const snapshot = await page.evaluate(() => {
      const viewport = document.querySelector('meta[name="viewport"]');
      const content = viewport ? viewport.getAttribute('content') || '' : '';
      return content;
    });
    const zoomBlocked = viewportBlocksZoom(snapshot);

    return {
      probeId: 'probe-zoom-blocker',
      runAt: new Date().toISOString(),
      baseUrl: targetUrl,
      results: [
        {
          criterionId: '1.4.4',
          framework: 'wcag-22',
          surfaceId: surface?.id || 'unknown',
          state,
          status: zoomBlocked ? 'fail' : 'pass',
          method: 'runtime-automation',
          evidence: `1.4.4 zoom-blocked=${zoomBlocked}`,
          severity: 'moderate',
        },
        {
          criterionId: '1.4.10',
          framework: 'wcag-22',
          surfaceId: surface?.id || 'unknown',
          state,
          status: 'candidate',
          method: 'runtime-automation',
          evidence: `1.4.10 zoom-blocked=${zoomBlocked}`,
          severity: 'minor',
        },
      ],
    };
  });

  emitProbeResult(payload);
}
