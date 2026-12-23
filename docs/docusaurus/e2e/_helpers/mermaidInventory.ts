import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const packageRoot = path.resolve(__dirname, '..', '..');

/** Set by global-setup.ts to the inventory file it wrote for this run. */
export const MERMAID_INVENTORY_ENV = 'EDGE_AI_E2E_MERMAID_INVENTORY';

export interface RawMermaidInventory {
  fences: unknown[];
  routes: unknown[];
}

function runValidator(flag: '--json' | '--routes-json'): unknown[] {
  return JSON.parse(execFileSync(process.execPath, ['scripts/validate-mermaid-accessibility.mjs', flag], {
    cwd: packageRoot,
    encoding: 'utf8',
  })) as unknown[];
}

/** Runs the Mermaid validator, which scans every deployed doc and is slow enough to matter per worker. */
export function collectMermaidInventory(): RawMermaidInventory {
  return { fences: runValidator('--json'), routes: runValidator('--routes-json') };
}

/** Writes this run's inventory once, so workers read it instead of re-running the validator. */
export function writeMermaidInventory(): string {
  const file = path.join(packageRoot, 'node_modules', '.cache', 'edge-ai-docs-e2e', 'mermaid-inventory.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(collectMermaidInventory()));
  return file;
}

export function readMermaidInventory(): RawMermaidInventory {
  const file = process.env[MERMAID_INVENTORY_ENV];
  return file && fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8')) as RawMermaidInventory
    : collectMermaidInventory();
}
