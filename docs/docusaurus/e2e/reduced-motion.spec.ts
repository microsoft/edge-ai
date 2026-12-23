import { test, expect, type Page } from '@playwright/test';
import { inventorySpec, visitInvariantPage } from './_helpers/a11yInvariants';
import { CATEGORY_TOGGLE, CONFIGURED_CATEGORIES, FIRST_CATEGORY, exactLabel } from './_helpers/sidebar';

// WCAG 2.3.3 Animation from Interactions and the prefers-reduced-motion
// contract: with reduced motion requested, nothing the site animates may keep a
// perceptible duration, and scrolling must not be smooth.
const MAX_REDUCED_DURATION_MS = 10;

const toMilliseconds = (list: string) => Math.max(0, ...list.split(',').map((value) => {
  const trimmed = value.trim();
  return trimmed.endsWith('ms') ? Number.parseFloat(trimmed) : Number.parseFloat(trimmed) * 1000;
}));

/** Tags every element that animates without the preference so the same elements are re-measured with it. */
async function tagAnimatedElements(page: Page): Promise<number> {
  return page.evaluate(() => {
    const ms = (list: string) => Math.max(0, ...list.split(',').map((value) => {
      const trimmed = value.trim();
      return trimmed.endsWith('ms') ? Number.parseFloat(trimmed) : Number.parseFloat(trimmed) * 1000;
    }));
    let count = 0;
    for (const element of Array.from(document.querySelectorAll('*'))) {
      const style = window.getComputedStyle(element);
      const animates = (ms(style.transitionDuration) > 0 && style.transitionProperty !== 'none')
        || (ms(style.animationDuration) > 0 && style.animationName !== 'none');
      if (animates) {
        element.setAttribute('data-e2e-animated', '');
        count += 1;
      }
    }
    return count;
  });
}

async function collectMotion(page: Page) {
  return page.evaluate(() => {
    const describe = (element: Element) => `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]}`;
    return {
      scrollBehavior: window.getComputedStyle(document.documentElement).scrollBehavior,
      elements: Array.from(document.querySelectorAll('[data-e2e-animated], [style*="transition"], [style*="animation"]')).map((element) => {
        const style = window.getComputedStyle(element);
        return {
          element: describe(element),
          transition: style.transitionDuration,
          animation: style.animationName === 'none' ? '0s' : style.animationDuration,
        };
      }),
    };
  });
}

function expectReduced(motion: Awaited<ReturnType<typeof collectMotion>>, context: string) {
  expect(motion.scrollBehavior, `${context}: scroll-behavior must be auto under reduced motion`).toBe('auto');
  const offenders = motion.elements.filter(({ transition, animation }) =>
    toMilliseconds(transition) > MAX_REDUCED_DURATION_MS || toMilliseconds(animation) > MAX_REDUCED_DURATION_MS);
  expect(offenders, `${context}: elements still animating under reduced motion: ${JSON.stringify(offenders)}`).toEqual([]);
}

test.describe('Reduced motion', () => {
  test('desktop chrome and content stop animating when reduced motion is requested', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await visitInvariantPage(page, { name: 'home', path: '/edge-ai/' });
    expect(await tagAnimatedElements(page), 'the home page should animate something without the preference').toBeGreaterThan(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expectReduced(await collectMotion(page), 'home');

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await visitInvariantPage(page, { name: FIRST_CATEGORY.label, path: FIRST_CATEGORY.landingRoute });
    await tagAnimatedElements(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expectReduced(await collectMotion(page), FIRST_CATEGORY.landingRoute);

    // Interactions that animate: a sidebar disclosure and the navbar menu.
    const category = page.locator(`nav.menu ${CATEGORY_TOGGLE}`).filter({ hasText: exactLabel(CONFIGURED_CATEGORIES[1].label) });
    await category.click();
    await expect(category).toHaveAttribute('aria-expanded', 'true');
    const topics = page.getByRole('banner').getByRole('button', { name: 'Topics' });
    await topics.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu', { name: 'Topics' })).toBeVisible();
    expectReduced(await collectMotion(page), 'after sidebar and menu interactions');
  });

  test.describe('on a mobile viewport', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('the navigation drawer and table of contents do not animate', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await visitInvariantPage(page, inventorySpec('/edge-ai/build-cicd/branch-strategy'));
      await tagAnimatedElements(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.locator('.theme-doc-toc-mobile button').click();
      await expect(page.locator('.theme-doc-toc-mobile button')).toHaveAttribute('aria-expanded', 'true');
      expectReduced(await collectMotion(page), 'expanded mobile table of contents');

      await page.locator('.navbar__toggle').click();
      await expect(page.locator('.navbar-sidebar')).toBeVisible();
      expectReduced(await collectMotion(page), 'open navigation drawer');
    });
  });
});
