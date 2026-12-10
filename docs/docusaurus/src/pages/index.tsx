import React from 'react';
import Layout from '@theme/Layout';
import HeroSection from '../components/HeroSection';
import { IconCard, BoxCard, CardGrid } from '../components/Cards';
import { iconCards, boxCards } from '../data/hubCards';
import { labelRegistry } from '../data/labelRegistry';
import styles from './styles.module.css';

const subtitle =
  'Production-ready Infrastructure as Code for edge AI solutions, with reusable components, deployment blueprints, and AI-assisted engineering practices.';

export default function Home(): React.ReactElement {
  return (
    <Layout title={labelRegistry.edgeAi} description={subtitle}>
      <HeroSection
        title={labelRegistry.edgeAi}
        subtitle={subtitle}
        cta={[
          {
            label: 'Get started',
            href: '/getting-started',
            primary: true,
          },
          {
            label: 'Read the platform overview',
            href: '/overview',
          },
        ]}
      />

      <main>
        <p className={styles.heroPurpose}>
          The Edge AI Platform helps teams deploy and operate edge AI workloads on Azure Arc-enabled
          Kubernetes with Azure IoT Operations, using Terraform or Bicep.
        </p>

        <section className={styles.sectionCompact} aria-labelledby="featured-title">
          <h2 id="featured-title" className={styles.srOnly}>
            Featured resources
          </h2>
          <CardGrid>
            {iconCards.map((card) => (
              <IconCard
                key={card.href}
                icon={card.icon}
                supertitle={card.supertitle}
                title={card.title}
                href={card.href}
              />
            ))}
          </CardGrid>
        </section>

        <section className={styles.section} aria-labelledby="deep-dive-title">
          <h2 id="deep-dive-title" className={styles.sectionTitle}>
            {labelRegistry.deepDive}
          </h2>
          <p className={styles.sectionSubtitle}>
            Explore guidance and reference material for building on the platform.
          </p>
          <p className={styles.sectionDescription}>
            Deep dive groups practical guides, architecture decisions, and planning resources that
            help you apply the platform in real projects.
          </p>
          <CardGrid columns={4}>
            {boxCards.map((card) => (
              <BoxCard key={card.title} {...card} />
            ))}
          </CardGrid>
        </section>
      </main>
    </Layout>
  );
}
