import type { Page } from '@playwright/test';
import { expect, nowPlaying, open, test } from './helpers';

/* Search: results, empty results, closing, and opening what was found. */

const searchbox = (page: Page) => page.getByRole('searchbox', { name: 'Search songs and artists' });
const hint = (page: Page) => page.locator('.search-hint');

/** Name of the first artist on Home, so the tests don't depend on the catalogue's contents. */
async function anArtist(page: Page): Promise<string> {
  return (await page.locator('.artist-card .row-title').first().textContent())!;
}

test('finding an artist and opening their page', async ({ page }) => {
  await open(page);
  const artist = await anArtist(page);
  await searchbox(page).click();
  await expect(hint(page)).toHaveText('Type a song title or an artist.');

  await searchbox(page).fill(artist);
  await expect(hint(page)).toHaveText(`Results for “${artist}”`);
  // Announced to screen readers, not just shown.
  await expect(hint(page)).toHaveAttribute('role', 'status');

  const artists = page.locator('section.list', { has: page.getByRole('heading', { name: 'Artists', exact: true }) });
  await artists.locator('.row-text', { has: page.getByText(artist, { exact: true }) }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: artist })).toBeVisible();
  await expect(searchbox(page)).toHaveValue('');
});

test('songs in the results can be played', async ({ page }) => {
  await open(page);
  // A song from Home's "Not ranked yet" list, searched by its title.
  const title = (await page.locator('section.list .row-title').first().textContent())!;
  await searchbox(page).fill(title);
  const songs = page.locator('section.list', { has: page.getByRole('heading', { name: 'Songs', exact: true }) });
  const match = songs.locator('.row', { has: page.getByText(title, { exact: true }) }).first();
  await expect(match).toBeVisible();
  await match.locator('.row-main').click();
  await expect(nowPlaying(page)).toContainText(title);
});

test('a search with no matches says so', async ({ page }) => {
  await open(page);
  await searchbox(page).fill('zzqxv no such music');
  await expect(hint(page)).toHaveText('Nothing matches “zzqxv no such music”.');
  await expect(page.getByRole('heading', { name: 'Songs', exact: true })).toHaveCount(0);
});

test('Escape and Cancel both close search and clear it', async ({ page }) => {
  await open(page);
  await searchbox(page).fill('rock');
  await expect(hint(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(hint(page)).toHaveCount(0);

  await searchbox(page).fill('rock');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(hint(page)).toHaveCount(0);
  await expect(searchbox(page)).toHaveValue('');
});

test('when the search API fails, the user is told', async ({ page }) => {
  await page.route('**/api/search**', (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  await open(page);
  await searchbox(page).fill('rock');
  await expect(hint(page)).toHaveText('Search is unavailable. Is the API server running?');
});
