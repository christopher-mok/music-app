import type { Page } from '@playwright/test';
import { dialog, expect, goTo, open, test, waitForSave } from './helpers';

/* Ranking: first impression, matchups, undo, hand-set scores, and saving. */

/** The song or artist the ranking dialog is asking about, from its title `Rank “…”`. */
async function ranking(page: Page): Promise<string> {
  const name = (await dialog(page).getAttribute('aria-label')) ?? '';
  const m = /^Rank “(.+)”$/.exec(name);
  expect(m, `dialog title "${name}"`).not.toBeNull();
  return m![1];
}

const ratingRows = (page: Page) => page.locator('.list .row .row-title');

test('start ranking: first impression, then a matchup places the second song', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Start ranking' }).click();

  await expect(dialog(page).getByText('First impression', { exact: true })).toBeVisible();
  const first = await ranking(page);
  // Nothing else is in "Loved it" yet, so the first song is placed without a matchup.
  await dialog(page).getByRole('button', { name: /Loved it/ }).click();

  // Straight on to the next unranked song, with the result of the first above it.
  await expect(dialog(page).getByRole('status')).toContainText(`${first} is #1 of 1 songs`);
  const second = await ranking(page);
  expect(second).not.toBe(first);

  await dialog(page).getByRole('button', { name: /Loved it/ }).click();
  await expect(dialog(page).getByText('Which do you like more?')).toBeVisible();
  await expect(dialog(page).getByText(/^Matchup 1 of up to/)).toBeVisible();
  await dialog(page).locator('.duel-card', { hasText: second }).click();

  await expect(dialog(page).getByRole('status')).toContainText(`${second} is #1 of 2 songs`);
  await dialog(page).getByRole('button', { name: 'See ranking' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Your ratings' })).toBeVisible();
  await expect(ratingRows(page)).toHaveText([second, first]);
});

test('undo takes back the last pick and asks the matchup again', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Start ranking' }).click();
  await dialog(page).getByRole('button', { name: /Loved it/ }).click();
  const second = await ranking(page);
  await dialog(page).getByRole('button', { name: /Loved it/ }).click();
  await dialog(page).locator('.duel-card', { hasText: second }).click();
  await expect(dialog(page).getByRole('status')).toContainText(`${second} is #1 of 2 songs`);

  await dialog(page).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(dialog(page).getByText('Which do you like more?')).toBeVisible();
  await expect(dialog(page).locator('.duel-card', { hasText: second })).toBeVisible();
});

test('"Too close" settles the song next to its opponent', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Start ranking' }).click();
  await dialog(page).getByRole('button', { name: /It was fine/ }).click();
  await dialog(page).getByRole('button', { name: /It was fine/ }).click();
  await dialog(page).getByRole('button', { name: 'Too close, put it here' }).click();
  await expect(dialog(page).getByRole('status')).toContainText('of 2 songs');
});

test('closing a ranking keeps what was finished, and it survives a reload', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Start ranking' }).click();
  const first = await ranking(page);
  const saved = waitForSave(page, '/api/me/ratings/songs');
  await dialog(page).getByRole('button', { name: /Not for me/ }).click();
  await dialog(page).getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog(page)).toHaveCount(0);
  await saved;

  await page.reload();
  await open(page);
  await goTo(page, 'Ratings');
  await expect(ratingRows(page)).toHaveText([first]);
  await expect(page.getByText('Everything is ranked')).toHaveCount(0);
});

test('Keep ranking needs two ranked songs first', async ({ page }) => {
  await open(page);
  await goTo(page, 'Ratings');
  await page.getByRole('button', { name: 'Keep ranking' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('contentinfo', { name: 'Player' }).getByRole('status')).toHaveText('Rank at least two songs first.');
});

test('Keep ranking runs open matchups and reports the score change', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Start ranking' }).click();
  await dialog(page).getByRole('button', { name: /Loved it/ }).click();
  await dialog(page).getByRole('button', { name: /Not for me/ }).click();
  await dialog(page).getByRole('button', { name: 'See ranking' }).click();

  await page.getByRole('button', { name: 'Keep ranking' }).click();
  await expect(dialog(page)).toHaveAccessibleName('Keep ranking songs');
  const winner = (await dialog(page).locator('.duel-card .duel-title').first().textContent())!;
  await dialog(page).locator('.duel-card').first().click();
  await expect(dialog(page).getByText(/^Matchup 2$/)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Done' }).click();

  await expect(page.getByText(new RegExp(`^Last matchup: ${winner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\+\\d+`))).toBeVisible();
});

test('a score typed by hand ranks the song at that score', async ({ page }) => {
  await open(page);
  const row = page.locator('.list .row').first();
  const title = (await row.locator('.row-title').textContent())!;
  await row.getByRole('button', { name: `More actions for ${title}` }).click();

  const score = dialog(page).getByRole('spinbutton', { name: 'Ranking score' });
  await score.fill('11');
  await expect(dialog(page).getByText('Enter 0–10')).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Rank song at this score' })).toBeDisabled();

  await score.fill('7.5');
  await expect(dialog(page).getByText('Loved it · matchups keep adjusting it')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Rank song at this score' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Re-rank (score 7.5)' })).toBeVisible();

  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await goTo(page, 'Ratings');
  const ranked = page.locator('.list .row').first();
  await expect(ranked.locator('.row-title')).toHaveText(title);
  await expect(ranked.locator('.row-score')).toHaveText('7.5 (your score)');
});

// Regression: setting the score disabled the focused submit button, focus fell to
// <body>, and Escape no longer closed the dialog (WCAG 2.1.2, 2.4.3).
test('after setting a score, focus stays in the dialog and Escape still closes it', async ({ page }) => {
  await open(page);
  const row = page.locator('.list .row').first();
  await row.locator('button[aria-label^="More actions"]').click();
  const score = dialog(page).getByRole('spinbutton', { name: 'Ranking score' });
  await score.fill('7.5');
  await dialog(page).getByRole('button', { name: 'Rank song at this score' }).click();
  await expect(score).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
});

test('an artist can be ranked from Home and shows under the Artists tab', async ({ page }) => {
  await open(page);
  const card = page.locator('.artist-card').first();
  const name = (await card.locator('.row-title').textContent())!;
  await card.getByRole('button', { name: `Rank ${name}` }).click();

  await expect(dialog(page)).toHaveAccessibleName(`Rank “${name}”`);
  await dialog(page).getByRole('button', { name: /Loved it/ }).click();
  // Not a backlog run, so the dialog shows the result instead of a next artist.
  await expect(dialog(page).getByText(`${name} is now #1 of 1 artists`)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'See full ranking' }).click();

  await expect(page.getByRole('button', { name: 'Artists', pressed: true })).toBeVisible();
  await expect(ratingRows(page)).toHaveText([name]);
});
