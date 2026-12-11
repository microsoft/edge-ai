import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { PAGES } from './_helpers/pages';

const sidebars = require('../sidebars.js') as {
  docsSidebar: Array<{ type: string; link?: { id?: string } }>;
};

const buildDir = path.resolve(__dirname, '..', 'build');

function builtFileFor(routePath: string): string {
  const relative = routePath.replace(/^\/edge-ai\/?/, '').split('?')[0].replace(/\/$/, '');
  return relative === '' ? path.join(buildDir, 'index.html') : path.join(buildDir, `${relative}.html`);
}

test.describe('route-class inventory', () => {
  test('every sidebar category has a representative landing page', () => {
    const sections = sidebars.docsSidebar
      .filter((item) => item.type === 'category')
      .map((item) => item.link?.id?.split('/')[0])
      .filter((section): section is string => Boolean(section));
    const covered = new Set(PAGES.map((page) => page.section).filter(Boolean));
    expect(sections.length).toBeGreaterThan(0);
    expect(sections.filter((section) => !covered.has(section))).toEqual([]);
  });

  test('every content feature class has at least one page', () => {
    const features = new Set(PAGES.flatMap((page) => page.features ?? []));
    for (const feature of ['table', 'mermaid', 'image', 'details', 'search'] as const) {
      expect(features.has(feature), `no inventory page exercises ${feature}`).toBe(true);
    }
  });

  test('every inventory page except the 404 probe exists in the build', () => {
    const missing = PAGES.filter((page) => !page.name.startsWith('not-found'))
      .map((page) => builtFileFor(page.path))
      .filter((file) => !fs.existsSync(file));
    expect(missing).toEqual([]);
  });
});
