import type { Page } from '@playwright/test';
import { dialog, expect, goTo, nowPlaying, open, playerStatus, test, waitForSave } from './helpers';

/* Playlists: create, add and remove songs, rename, delete, play, and saving. */

/** Make a playlist from the Playlists page; ends on the new playlist's page. */
async function create(page: Page, name: string) {
  await goTo(page, 'Playlists');
  await page.getByRole('main').getByRole('button', { name: 'New playlist' }).click();
  await expect(dialog(page)).toHaveAccessibleName('New playlist');
  await dialog(page).getByLabel('Name').fill(name);
  await dialog(page).getByLabel('Name').press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** Add the first "Not ranked yet" song on Home to a playlist; returns its title. */
async function addFirstSong(page: Page, playlist: string): Promise<string> {
  await goTo(page, 'Home');
  const row = page.locator('section.list .row').first();
  const title = (await row.locator('.row-title').textContent())!;
  await row.getByRole('button', { name: `More actions for ${title}` }).click();
  const toggle = dialog(page).getByRole('button', { name: new RegExp(`^${playlist}`) });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toContainText('Added · remove');
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  return title;
}

test('a new playlist starts empty and takes focus to its heading', async ({ page }) => {
  await open(page);
  await create(page, 'Road trip');
  await expect(page.getByRole('heading', { level: 1, name: 'Road trip' })).toBeFocused();
  await expect(page.getByText('No songs yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play all' })).toBeDisabled();
});

test('a blank name does not create a playlist', async ({ page }) => {
  await open(page);
  await goTo(page, 'Playlists');
  await page.getByRole('main').getByRole('button', { name: 'New playlist' }).click();
  await dialog(page).getByLabel('Name').fill('   ');
  await dialog(page).getByRole('button', { name: 'Create playlist' }).click();
  await expect(dialog(page)).toBeVisible();
});

test('songs are added from the song menu and removed the same way', async ({ page }) => {
  await open(page);
  await create(page, 'Road trip');
  const title = await addFirstSong(page, 'Road trip');

  await goTo(page, 'Playlists');
  await page.getByRole('button', { name: /^Open Road trip: Made by you 1 song$/ }).click();
  const rows = page.locator('.list .row');
  await expect(rows.locator('.row-title')).toHaveText([title]);

  await rows.first().getByRole('button', { name: `More actions for ${title}` }).click();
  await dialog(page).getByRole('button', { name: /^Road trip/ }).click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('No songs yet.')).toBeVisible();
});

test('Play all plays the playlist and the player links back to it', async ({ page }) => {
  await open(page);
  await create(page, 'Road trip');
  const title = await addFirstSong(page, 'Road trip');
  await page.getByRole('button', { name: /^Open Road trip/ }).first().click();

  await page.getByRole('button', { name: 'Play all' }).click();
  await expect(nowPlaying(page)).toContainText(title);
  await goTo(page, 'Home');
  await playerStatus(page).getByRole('button', { name: 'Road trip' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Road trip' })).toBeVisible();
});

test('renaming a playlist', async ({ page }) => {
  await open(page);
  await create(page, 'Road trip');
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(dialog(page)).toHaveAccessibleName('Rename playlist');
  await expect(dialog(page).getByLabel('Name')).toHaveValue('Road trip');
  await dialog(page).getByLabel('Name').fill('Long drive');
  await dialog(page).getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Long drive' })).toBeVisible();
  await expect(page).toHaveTitle('Long drive · Crate');
});

test('deleting a playlist returns to Playlists, and Back does not reopen it', async ({ page }) => {
  await open(page);
  await create(page, 'Road trip');
  await page.getByRole('button', { name: 'Rename' }).click();
  await dialog(page).getByRole('button', { name: 'Delete playlist' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Playlists' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open Road trip/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByText('That playlist no longer exists.')).toHaveCount(0);
});

test('playlists survive a reload', async ({ page }) => {
  await open(page);
  const saved = waitForSave(page, '/api/me/playlists');
  await create(page, 'Road trip');
  await saved;
  await page.reload();
  await open(page);
  await goTo(page, 'Playlists');
  await expect(page.getByRole('button', { name: /^Open Road trip/ })).toBeVisible();
});
