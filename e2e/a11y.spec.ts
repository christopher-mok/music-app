import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/* Basic accessibility and keyboard checks. These do not replace a screen reader pass. */

const PAGES = ['Home', 'Recommendations', 'Ratings', 'Playlists'] as const;

async function open(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Loading your crate…')).toHaveCount(0, { timeout: 15_000 });
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main', exact: true });

/** Serious and critical WCAG 2.x A and AA problems axe can find on its own. */
async function axeProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.target.join(' ')}`);
}

for (const name of PAGES) {
  test(`${name} page has no serious axe violations`, async ({ page }) => {
    await open(page);
    await nav(page).getByRole('button', { name }).click();
    await expect(nav(page).getByRole('button', { name })).toHaveAttribute('aria-current', 'page');
    expect(await axeProblems(page)).toEqual([]);
  });
}

test('Artist page has no serious axe violations', async ({ page }) => {
  await open(page);
  // The name button inside the first artist card or row opens that artist's page.
  await page.locator('.artist-card-main button, .row-main.is-link button').first().click();
  await expect(page.locator('h1.artist-name')).toBeVisible();
  expect(await axeProblems(page)).toEqual([]);
});

test('each screen names the tab and moves focus to its heading (WCAG 2.4.2, 2.4.3)', async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle('Home · Crate');
  // Loading the app does not move focus.
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

  const screens = [
    ['Recommendations', 'Recommendations · Crate', 'Recommendations'],
    ['Ratings', 'Ratings · Crate', 'Your ratings'],
    ['Playlists', 'Playlists · Crate', 'Playlists'],
  ] as const;
  for (const [button, title, heading] of screens) {
    await nav(page).getByRole('button', { name: button }).click();
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeFocused();
  }

  await page.getByRole('button', { name: 'Your profile' }).click();
  await expect(page).toHaveTitle('Your profile · Crate');
});

test('no sideways scrolling at 320px wide (WCAG 1.4.10)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page);
  const compact = page.getByRole('navigation', { name: 'Main, compact' });
  // Home first (already open), then the tab bar's screens.
  for (const name of ['Home', 'For you', 'Ratings', 'Playlists']) {
    if (name !== 'Home') await compact.getByRole('button', { name }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const { scroll, client } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(scroll, `${name} scrolls sideways`).toBeLessThanOrEqual(client);
  }
  // The search field keeps a usable width rather than being squeezed out.
  const search = await page.getByRole('searchbox', { name: 'Search songs and artists' }).boundingBox();
  expect(search!.width).toBeGreaterThanOrEqual(200);
  const profile = await page.getByRole('button', { name: 'Your profile' }).boundingBox();
  expect(profile!.x + profile!.width).toBeLessThanOrEqual(320);
});

test('main navigation works with the keyboard alone', async ({ page }) => {
  await open(page);
  // Tab until the Ratings nav button has focus, then press Enter.
  const ratings = nav(page).getByRole('button', { name: 'Ratings' });
  for (let i = 0; i < 30 && !(await ratings.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(ratings).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(ratings).toHaveAttribute('aria-current', 'page');
});

test('focused buttons show a visible focus ring', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const s = getComputedStyle(el);
    return { tag: el.tagName, style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(outline.tag).toBe('BUTTON');
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThanOrEqual(2);
});

test('a dialog takes focus, closes on Escape, and gives focus back', async ({ page }) => {
  await open(page);
  const queue = page.getByRole('button', { name: 'Queue' });
  await queue.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(queue).toBeFocused();
});

test('the queue dialog has no serious axe violations', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Queue' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await axeProblems(page)).toEqual([]);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`visualizer, reduced motion: ${reducedMotion}`, () => {
    test.use({ reducedMotion });

    test('warns about flashing before showing anything', async ({ page }) => {
      await open(page);
      const opener = page.getByRole('button', { name: 'Visualizer' });
      await opener.click();

      const warning = page.getByRole('alertdialog', { name: 'Flashing lights and fast motion' });
      await expect(warning).toBeVisible();
      await expect(warning.getByText('Your system also asks for reduced motion.')).toHaveCount(reducedMotion === 'reduce' ? 1 : 0);
      await expect(warning.getByRole('button', { name: 'Show visualizer' })).toBeFocused();
      await expect(page.locator('.viz-stage canvas')).toHaveCount(0);

      // Escape backs out without starting it, and focus goes back to the opener.
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Visualizer' })).toHaveCount(0);
      await expect(opener).toBeFocused();
    });

    test('asks only once per visit', async ({ page }) => {
      await open(page);
      const opener = page.getByRole('button', { name: 'Visualizer' });
      await opener.click();
      await page.getByRole('button', { name: 'Show visualizer' }).click();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await page.keyboard.press('Escape');

      await opener.click();
      await expect(page.getByRole('dialog', { name: 'Visualizer' })).toBeVisible();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    });
  });
}
