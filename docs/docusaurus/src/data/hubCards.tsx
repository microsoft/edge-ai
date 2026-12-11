import React from 'react';
import {
  GettingStartedIcon,
  AgentsPromptsIcon,
  InstructionsSkillsIcon,
  WorkflowsIcon,
  DesignThinkingIcon,
  TemplatesExamplesIcon,
} from '../components/Icons';
import { labelRegistry } from './labelRegistry';

export interface IconCardData {
  icon: React.ReactNode;
  supertitle: string;
  title: string;
  href: string;
  description: string;
}

export interface BoxCardData {
  title: string;
  description: string;
  links: { label: string; href: string }[];
  icon?: string;
}

export const iconCards: IconCardData[] = [
  {
    icon: <GettingStartedIcon />,
    supertitle: labelRegistry.forUsers,
    title: labelRegistry.deployThePlatform,
    href: '/getting-started/general-user',
    description: 'Deploy an existing blueprint to Azure in 30 to 60 minutes',
  },
  {
    icon: <WorkflowsIcon />,
    supertitle: labelRegistry.forBlueprintDevelopers,
    title: labelRegistry.buildBlueprints,
    href: '/getting-started/blueprint-developer',
    description: 'Combine components into deployment scenarios for your business goals',
  },
  {
    icon: <InstructionsSkillsIcon />,
    supertitle: labelRegistry.forFeatureDevelopers,
    title: labelRegistry.developComponents,
    href: '/getting-started/feature-developer',
    description: 'Develop, test, and contribute new platform components',
  },
  {
    icon: <DesignThinkingIcon />,
    supertitle: labelRegistry.solutionAdrLibrary,
    title: labelRegistry.architectureDecisions,
    href: '/solution-adr-library',
    description: 'Architecture decision records for edge AI solutions',
  },
  {
    icon: <TemplatesExamplesIcon />,
    supertitle: labelRegistry.observability,
    title: labelRegistry.monitorEdgeWorkloads,
    href: '/observability',
    description: 'Monitoring, logging, and metrics for cloud and edge components',
  },
  {
    icon: <AgentsPromptsIcon />,
    supertitle: labelRegistry.githubCopilot,
    title: labelRegistry.aiAssistedEngineering,
    href: '/github-copilot',
    description: 'Prompts, instructions, and agents that accelerate platform work',
  },
];

export const boxCards: BoxCardData[] = [
  {
    icon: '/img/icons/i_quickstart.svg',
    title: labelRegistry.quickStart,
    description: 'Get up and running quickly',
    links: [
      { label: 'Getting started guide', href: '/getting-started' },
      { label: 'Deploy a blueprint', href: '/getting-started/general-user' },
      { label: 'Platform overview', href: '/overview' },
    ],
  },
  {
    icon: '/img/icons/i_build-ai.svg',
    title: labelRegistry.buildCicd,
    description: 'Build, test, and ship with confidence',
    links: [
      { label: 'Build and CI/CD guide', href: '/build-cicd' },
      { label: 'Branch strategy', href: '/build-cicd/branch-strategy' },
      { label: 'Contributing guide', href: '/contributing' },
    ],
  },
  {
    icon: '/img/icons/i_plan-architect.svg',
    title: labelRegistry.planAndArchitect,
    description: 'Structure work before deploying',
    links: [
      { label: 'Project planning', href: '/project-planning' },
      { label: 'Architecture decision records', href: '/solution-adr-library' },
      { label: 'Security plans', href: '/solution-security-plan-library' },
    ],
  },
  {
    icon: '/img/icons/i_customize.svg',
    title: labelRegistry.customizeAndExtend,
    description: 'Tailor the platform to your scenario',
    links: [
      { label: 'Feature developer guide', href: '/getting-started/feature-developer' },
      { label: 'Technology papers', href: '/solution-technology-paper-library' },
      { label: 'GitHub Copilot guides', href: '/github-copilot' },
    ],
  },
];
