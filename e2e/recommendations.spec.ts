import type { Page } from '@playwright/test';
import { expect, goTo, likeArtists, nowPlaying, open, playerStatus, test, waitForSave } from './helpers';

/* Recommendations: the song feed, generated playlists, tuning, and "why" explanations. */

const feedCards = (page: Page) => page.locator('ol.feed > li');
const COLD = 'These songs are not based on your ratings yet.';

test('a new user gets a popular feed, marked as not personal yet', async ({ page }) => {
  await open(page);
  await goTo(page, 'Recommendations');
  await expect(page.getByRole('button', { name: 'Song feed', pressed: true })).toBeVisible();
  await expect(feedCards(page).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(COLD)).toBeVisible();

  // The note links to where ratings are made.
  await page.getByRole('button', { name: 'Rank artists' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your ratings' })).toBeVisible();
});

test('with three loved artists the feed is personal and explains itself', async ({ page, request }) => {
  await likeArtists(request);
  await open(page);
  await goTo(page, 'Recommendations');
  await expect(feedCards(page).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(COLD)).toHaveCount(0);

  const why = feedCards(page).first().locator('.why-toggle');
  await expect(why).toHaveAccessibleName('Why this?');
  await expect(why).toHaveAttribute('aria-expanded', 'false');
  await why.click();
  await expect(why).toHaveAttribute('aria-expanded', 'true');
  await expect(why).toHaveAccessibleName('Hide why');
  // useId values contain colons, so match the id as an attribute rather than with #.
  await expect(page.locator(`[id="${await why.getAttribute('aria-controls')}"]`)).toBeVisible();
});

test('"Load more" adds songs to the feed', async ({ page }) => {
  await open(page);
  await goTo(page, 'Recommendations');
  await expect(feedCards(page).first()).toBeVisible({ timeout: 15_000 });
  const before = await feedCards(page).count();
  const more = page.getByRole('button', { name: 'Load more' });
  // The feed may already be loading the next page on its own as the end scrolls into view.
  if (await more.isVisible()) await more.click();
  await expect.poll(() => feedCards(page).count(), { timeout: 15_000 }).toBeGreaterThan(before);
});

test('a genre chip restarts the feed in that genre', async ({ page }) => {
  await open(page);
  await goTo(page, 'Recommendations');
  await expect(feedCards(page).first()).toBeVisible({ timeout: 15_000 });
  const chip = page.locator('.chips .chip').nth(1); // the first real genre, after "Any"
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.chips .chip', { hasText: 'Any' })).toHaveAttribute('aria-pressed', 'false');
  await expect(feedCards(page).first().or(page.getByText('Nothing playable matches that. Try another genre.'))).toBeVisible({ timeout: 15_000 });
});

test('playing from the feed links the player back to "Your feed"', async ({ page }) => {
  await open(page);
  await goTo(page, 'Recommendations');
  const card = feedCards(page).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  const title = (await card.locator('.feature-title').textContent())!;

  await card.getByRole('button', { name: `Play: ${title}` }).click();
  await expect(nowPlaying(page)).toContainText(title);
  await expect(card.getByRole('button', { name: `Pause: ${title}` })).toBeVisible();

  await goTo(page, 'Home');
  await playerStatus(page).getByRole('button', { name: 'Your feed' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Recommendations' })).toBeVisible();
});

test('a generated playlist can be saved and shows under Playlists', async ({ page }) => {
  await open(page);
  await goTo(page, 'Recommendations');
  await page.getByRole('button', { name: 'A playlist' }).click();
  await page.getByLabel('What is the playlist for? (optional)').fill('songs for a long drive');
  await page.getByRole('button', { name: 'Generate playlist' }).click();

  const result = page.locator('section.panel', { has: page.locator('.feature-title.is-large') });
  await expect(result).toBeVisible({ timeout: 15_000 });
  const name = (await result.locator('.feature-title').textContent())!;
  expect(await result.locator('.list .row').count()).toBeGreaterThan(0);

  await result.getByRole('button', { name: 'Save to playlists' }).click();
  await expect(result.getByRole('button', { name: 'Saved to playlists' })).toBeVisible();

  await goTo(page, 'Playlists');
  await expect(page.getByRole('button', { name: new RegExp(`^Open ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: Generated from “songs for a long drive”`) })).toBeVisible();
});

test('regenerating keeps the last playlist under "Earlier results"', async ({ page }) => {
  await open(page);
  await goTo(page, 'Recommendations');
  await page.getByRole('button', { name: 'A playlist' }).click();
  await page.getByRole('button', { name: 'Generate playlist' }).click();
  const regenerate = page.getByRole('button', { name: 'Regenerate' });
  await expect(regenerate).toBeVisible({ timeout: 15_000 });
  await regenerate.click();
  await expect(page.getByRole('heading', { name: 'Earlier results' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.history-row')).toHaveCount(1);
});

test('tuning a signal is saved, and reset puts the defaults back', async ({ page }) => {
  await open(page);
  await goTo(page, 'Recommendations');
  const tune = page.getByRole('button', { name: 'Tune', exact: true });
  await tune.click();
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveAttribute('aria-expanded', 'true');

  const reset = page.getByRole('button', { name: 'Reset to defaults' });
  await expect(reset).toBeDisabled();
  const slider = page.getByRole('slider', { name: /Shared listeners/ });
  const before = await slider.inputValue();
  const saved = waitForSave(page, '/api/me/tuning');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(slider).not.toHaveValue(before);
  await saved;
  await expect(reset).toBeEnabled();

  await reset.click();
  await expect(slider).toHaveValue(before);
  await expect(reset).toBeDisabled();
});
