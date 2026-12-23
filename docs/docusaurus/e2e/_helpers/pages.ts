export interface PageSpec {
  name: string;
  path: string;
  /** Sidebar category directory this page represents, when it is a category landing. */
  section?: string;
  /** Content features the page exercises, used to keep the inventory representative. */
  features?: ReadonlyArray<'table' | 'mermaid' | 'image' | 'details' | 'search'>;
}

/**
 * Route-class inventory: one page per route class and per sidebar category, not a
 * crawl of every page. e2e/route-inventory.spec.ts fails when a sidebar category
 * has no entry here or an entry has no built page.
 */
export const PAGES: readonly PageSpec[] = [
  { name: 'home', path: '/edge-ai/' },
  { name: 'platform overview', path: '/edge-ai/overview', features: ['mermaid'] },
  { name: 'getting-started', path: '/edge-ai/getting-started', section: 'getting-started' },
  { name: 'contributing', path: '/edge-ai/contributing', section: 'contributing' },
  { name: 'build-cicd', path: '/edge-ai/build-cicd', section: 'build-cicd' },
  { name: 'observability', path: '/edge-ai/observability', section: 'observability' },
  { name: 'project-planning', path: '/edge-ai/project-planning', section: 'project-planning' },
  { name: 'solution-adr-library', path: '/edge-ai/solution-adr-library', section: 'solution-adr-library' },
  {
    name: 'solution-security-plan-library',
    path: '/edge-ai/solution-security-plan-library',
    section: 'solution-security-plan-library',
  },
  {
    name: 'solution-technology-paper-library',
    path: '/edge-ai/solution-technology-paper-library',
    section: 'solution-technology-paper-library',
  },
  { name: 'github-copilot', path: '/edge-ai/github-copilot', section: 'github-copilot' },
  { name: 'content (branch strategy)', path: '/edge-ai/build-cicd/branch-strategy', features: ['mermaid', 'table'] },
  { name: 'content (roadmap)', path: '/edge-ai/roadmap', features: ['mermaid', 'table'] },
  { name: 'content (contributions charts)', path: '/edge-ai/contributions', features: ['mermaid', 'table'] },
  { name: 'content (GitOps ADR)', path: '/edge-ai/solution-adr-library/cicd-gitops', features: ['image'] },
  {
    name: 'content (messaging design)',
    path: '/edge-ai/solution-technology-paper-library/aio-messaging-design',
    features: ['details', 'image'],
  },
  { name: 'search', path: '/edge-ai/search', features: ['search'] },
  { name: 'search with query', path: '/edge-ai/search?q=terraform', features: ['search'] },
  { name: 'accessibility statement', path: '/edge-ai/accessibility' },
  { name: 'not-found (404)', path: '/edge-ai/this-page-does-not-exist' },
];
