import { iconCards, boxCards } from '../hubCards';
import { labelRegistry } from '../labelRegistry';

const registryValues = new Set<string>(Object.values(labelRegistry));

describe('hubCards data', () => {
  it('exposes icon cards with every required field', () => {
    expect(iconCards.length).toBeGreaterThan(0);
    for (const card of iconCards) {
      expect(card.supertitle).toBeTruthy();
      expect(card.title).toBeTruthy();
      expect(card.href).toMatch(/^\//);
      expect(card.description).toBeTruthy();
      expect(card.icon).toBeTruthy();
    }
  });

  it('takes icon-card supertitles and titles from the label registry', () => {
    for (const card of iconCards) {
      expect(registryValues.has(card.supertitle)).toBe(true);
      expect(registryValues.has(card.title)).toBe(true);
    }
    expect(iconCards[0]).toMatchObject({
      supertitle: labelRegistry.forUsers,
      title: labelRegistry.deployThePlatform,
      href: '/getting-started/general-user',
    });
  });

  it('exposes unique icon-card hrefs and accessible names', () => {
    const hrefs = iconCards.map((card) => card.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const names = iconCards.map((card) => `${card.supertitle}: ${card.title}`);
    expect(new Set(names).size).toBe(names.length);
  });

  it('exposes box cards titled from the label registry, each with unique links', () => {
    expect(boxCards.length).toBeGreaterThan(0);
    for (const card of boxCards) {
      expect(registryValues.has(card.title)).toBe(true);
      expect(card.description).toBeTruthy();
      expect(card.icon).toMatch(/^\/img\/icons\/.+\.svg$/);
      expect(card.links.length).toBeGreaterThan(0);
      for (const link of card.links) {
        expect(link.label).toBeTruthy();
        expect(link.href).toMatch(/^\//);
      }
      const hrefs = card.links.map((link) => link.href);
      expect(new Set(hrefs).size).toBe(hrefs.length);
    }
  });

  it('exposes unique box-card titles', () => {
    const titles = boxCards.map((card) => card.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
});

describe('labelRegistry', () => {
  it('maps each concept to a single non-empty label', () => {
    const values = Object.values(labelRegistry);
    for (const value of values) {
      expect(value.trim()).toBe(value);
      expect(value.length).toBeGreaterThan(0);
    }
    expect(new Set(values).size).toBe(values.length);
  });
});
