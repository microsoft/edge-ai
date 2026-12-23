import { MERMAID_INVENTORY_ENV, writeMermaidInventory } from './_helpers/mermaidInventory';

// Workers inherit environment variables set here, so every worker reads the
// Mermaid inventory this run produced instead of re-running the validator.
export default function globalSetup(): void {
  process.env[MERMAID_INVENTORY_ENV] = writeMermaidInventory();
}
