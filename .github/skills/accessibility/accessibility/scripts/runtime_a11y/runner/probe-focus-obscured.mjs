// Copyright (c) 2026 Microsoft Corporation. All rights reserved.
// SPDX-License-Identifier: MIT
import { buildProbeResults, emitProbeResult, runProbeWithPage } from './_shared.mjs';

export function focusObscuredStatus(snapshot) {
  if ((snapshot?.renderedFocusableCount || 0) === 0) {
    return 'not-applicable';
  }
  return (snapshot?.obscuredCount || 0) > 0 ? 'fail' : 'pass';
}

export async function runProbe() {
  const payload = await runProbeWithPage(async ({ page, surface, state, targetUrl }) => {
    const snapshot = await page.evaluate(() => {
      const focusables = Array.from(document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="button"]'));
      const observations = [];

      const renderedFocusables = focusables.filter((element) => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none'
          && style.visibility !== 'hidden'
          && rect.width > 0
          && rect.height > 0;
      });

      for (const element of renderedFocusables.slice(0, 5)) {
        element.focus();
        const rect = element.getBoundingClientRect();
        const pointX = Math.min(Math.max(rect.left + 1, 0), window.innerWidth - 1);
        const pointY = Math.min(Math.max(rect.top + 1, 0), window.innerHeight - 1);
        const covering = document.elementFromPoint(pointX, pointY);
        const coveringStyle = covering ? window.getComputedStyle(covering) : null;
        const isCovered = Boolean(
          covering &&
            covering !== element &&
            ['fixed', 'sticky'].includes(coveringStyle?.position || '') &&
            rect.top >= 0 &&
            rect.left >= 0 &&
            rect.bottom <= window.innerHeight &&
            rect.right <= window.innerWidth,
        );
        const outOfViewport = rect.top < 0 || rect.left < 0 || rect.bottom > window.innerHeight || rect.right > window.innerWidth;
        observations.push({
          tagName: element.tagName.toLowerCase(),
          rect: `${Math.round(rect.width)}x${Math.round(rect.height)}`,
          isCovered,
          outOfViewport,
        });
      }

      return {
        focusableCount: focusables.length,
        renderedFocusableCount: renderedFocusables.length,
        obscuredCount: observations.filter((entry) => entry.isCovered || entry.outOfViewport).length,
        observations,
      };
    });
    const results = await buildProbeResults({
      probeId: 'probe-focus-obscured',
      surfaceId: surface?.id || 'unknown',
      state,
      evidence: `${targetUrl} ${JSON.stringify(snapshot)}`,
      decideStatus: focusObscuredStatus(snapshot),
      informStatus: snapshot.renderedFocusableCount === 0 ? 'not-applicable' : 'partial',
    });

    return {
      probeId: 'probe-focus-obscured',
      runAt: new Date().toISOString(),
      baseUrl: targetUrl,
      results,
    };
  });

  emitProbeResult(payload);
}
