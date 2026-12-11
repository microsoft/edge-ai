// Copyright (c) 2026 Microsoft Corporation. All rights reserved.
// SPDX-License-Identifier: MIT
import { emitProbeResult, runProbeWithPage } from './_shared.mjs';

export function textSpacingStatus(snapshot) {
  if (!snapshot || snapshot.clippedElementCount === undefined) {
    return 'not-applicable';
  }
  return snapshot.clippedElementCount > 0 ? 'fail' : 'candidate';
}

export async function runProbe() {
  const payload = await runProbeWithPage(async ({ page, surface, state, targetUrl }) => {
    const snapshot = await page.evaluate(() => {
      const style = document.createElement('style');
      style.setAttribute('data-runtime-a11y-spacing', 'true');
      style.textContent = `
        * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }
        p { margin-bottom: 2em !important; }
      `;
      document.head.appendChild(style);

      const clipped = [];
      const elements = Array.from(document.querySelectorAll(
        'header *, main *, [role="main"] *, footer *, section[aria-labelledby] *',
      )).filter((element) =>
        !element.closest(
          'svg, .navbar-sidebar, [class*="skipToContent"], pre, .dropdown__menu',
        ),
      );
      for (const element of elements) {
        const computed = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        const visuallyHidden = rect.width <= 1 || rect.height <= 1;
        const containsText = (element.textContent || '').trim().length > 0;
        if (
          !containsText
          || element.getClientRects().length === 0
          || computed.display === 'none'
          || computed.visibility === 'hidden'
          || visuallyHidden
        ) {
          continue;
        }
        const clipsX = /hidden|clip/.test(computed.overflowX);
        const clipsY = /hidden|clip/.test(computed.overflowY);
        const isHiddenOverflow = (
          clipsY && element.scrollHeight > element.clientHeight + 1
        ) || (
          clipsX && element.scrollWidth > element.clientWidth + 1
        );
        if (isHiddenOverflow) {
          clipped.push(element.tagName.toLowerCase());
        }
      }

      return {
        clippedElementCount: clipped.length,
      };
    });

    return {
      probeId: 'probe-text-spacing',
      runAt: new Date().toISOString(),
      baseUrl: targetUrl,
      results: [
        {
          criterionId: '1.4.12',
          framework: 'wcag-22',
          surfaceId: surface?.id || 'unknown',
          state,
          status: textSpacingStatus(snapshot),
          method: 'runtime-automation',
          evidence: `1.4.12 clipped elements=${snapshot.clippedElementCount}`,
          severity: 'serious',
        },
      ],
    };
  });

  emitProbeResult(payload);
}
