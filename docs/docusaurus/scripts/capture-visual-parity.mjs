// Captures paired screenshots of the Edge AI and HVE Core documentation sites for
// visual-parity review. Review evidence only; this is not a pixel-diff gate.
//
// Both sites must already be served:
//   Edge AI:  npm run build && npm run serve:ci                  (http://127.0.0.1:3001/edge-ai/)
//   HVE Core: build its docs/docusaurus at the pinned commit and run
//             `node e2e/static-server.mjs` with PORT=3002       (http://127.0.0.1:3002/hve-core/)
// Override the origins with EDGE_AI_ORIGIN and HVE_CORE_ORIGIN.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(currentDir, '..', 'a11y-output', 'visual-parity');

const SITES = [
  {
    id: 'edge-ai',
    origin: process.env.EDGE_AI_ORIGIN ?? 'http://127.0.0.1:3001',
    pages: { home: '/edge-ai/', doc: '/edge-ai/getting-started', search: '/edge-ai/search?q=deploy' },
  },
  {
    id: 'hve-core',
    origin: process.env.HVE_CORE_ORIGIN ?? 'http://127.0.0.1:3002',
    pages: { home: '/hve-core/', doc: '/hve-core/docs/getting-started/', search: '/hve-core/search/?q=deploy' },
  },
];

const VIEWPORTS = [
  { id: 'desktop', width: 1280, height: 800 },
  { id: 'reflow-320', width: 320, height: 800 },
];

const MODES = ['light', 'dark', 'forced-colors'];

async function waitForHydration(page) {
  await page.waitForFunction(() => document.documentElement.dataset.hasHydrated === 'true', undefined, {
    timeout: 30000,
  });
}

async function capture(browser, site, pageId, route, viewport, mode) {
  const colorScheme = mode === 'dark' ? 'dark' : 'light';
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    colorScheme,
    forcedColors: mode === 'forced-colors' ? 'active' : 'none',
    reducedMotion: 'reduce',
  });
  await context.addInitScript((theme) => {
    window.localStorage.setItem('theme', theme);
  }, colorScheme);
  const page = await context.newPage();
  try {
    await page.goto(`${site.origin}${route}`, { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
    await page.evaluate(() => document.fonts.ready);
    const file = `${pageId}--${viewport.id}--${mode}--${site.id}.png`;
    await page.screenshot({ path: path.join(outputDir, file), fullPage: false });
    return file;
  } finally {
    await context.close();
  }
}

async function main() {
  fs.mkdirSync(outputDir, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const rows = [];
  try {
    for (const pageId of Object.keys(SITES[0].pages)) {
      for (const viewport of VIEWPORTS) {
        for (const mode of MODES) {
          const files = [];
          for (const site of SITES) {
            files.push(await capture(browser, site, pageId, site.pages[pageId], viewport, mode));
          }
          rows.push(`| ${pageId} | ${viewport.id} | ${mode} | ![Edge AI](${files[0]}) | ![HVE Core](${files[1]}) |`);
        }
      }
    }
  } finally {
    await browser.close();
  }
  const index = [
    '# Visual parity capture',
    '',
    `Captured ${new Date().toISOString()}.`,
    '',
    '| Page | Viewport | Mode | Edge AI | HVE Core |',
    '|------|----------|------|---------|----------|',
    ...rows,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(outputDir, 'index.md'), index, 'utf8');
  console.log(`[visual parity] wrote ${rows.length * 2} screenshots to ${outputDir}`);
}

await main();
