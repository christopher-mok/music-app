import { dialog, expect, goTo, nav, open, playerStatus, test } from './helpers';

/* Moving around: back and forward, drilling into artists, and the phone tab bar. */

test('Back and Forward walk the app history, and are disabled at either end', async ({ page }) => {
  await open(page);
  const back = page.getByRole('button', { name: 'Back', exact: true });
  const forward = page.getByRole('button', { name: 'Forward', exact: true });
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();

  await goTo(page, 'Ratings');
  await goTo(page, 'Playlists');
  await back.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your ratings' })).toBeVisible();
  await back.click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome back/ })).toBeVisible();
  await expect(back).toBeDisabled();

  await forward.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your ratings' })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'Ratings' })).toHaveAttribute('aria-current', 'page');
});

test("the browser's own Back button works too", async ({ page }) => {
  await open(page);
  await goTo(page, 'Ratings');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome back/ })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1, name: 'Your ratings' })).toBeVisible();
});

test("the artist link in the player opens the artist's page", async ({ page }) => {
  await open(page);
  const artistLink = playerStatus(page).getByRole('button').first();
  const artist = (await artistLink.textContent())!;
  await artistLink.click();
  await expect(page.getByRole('heading', { level: 1, name: artist })).toBeVisible();
  await expect(page).toHaveTitle(`${artist} · Crate`);
});

test('"Go to" in the song menu opens the artist', async ({ page }) => {
  await open(page);
  const row = page.locator('section.list .row').first();
  const title = (await row.locator('.row-title').textContent())!;
  const artist = (await row.locator('.row-sub').textContent())!;
  await row.getByRole('button', { name: `More actions for ${title}` }).click();
  await dialog(page).getByRole('button', { name: `Go to ${artist}` }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: artist })).toBeVisible();
});

test.describe('at phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the tab bar replaces the sidebar, and Home moves to the top bar', async ({ page }) => {
    await open(page);
    await expect(nav(page)).toBeHidden();
    const tabs = page.getByRole('navigation', { name: 'Main, compact' });
    await expect(tabs).toBeVisible();

    await tabs.getByRole('button', { name: 'For you' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Recommendations' })).toBeVisible();
    await expect(tabs.getByRole('button', { name: 'For you' })).toHaveAttribute('aria-current', 'page');

    await page.getByRole('main').getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: /^Welcome back/ })).toBeVisible();
  });
});
