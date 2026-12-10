import type { Page } from '@playwright/test';
import { audioPlaying, dialog, expect, nowPlaying, open, player, playerStatus, test } from './helpers';

/* The player bar: playing from a list, skipping, the queue, and keyboard shortcuts. */

/** Home's "Not ranked yet" list. */
const unrankedRows = (page: Page) => page.locator('section.list .row');

async function titles(page: Page, n: number): Promise<string[]> {
  return (await unrankedRows(page).locator('.row-title').allTextContents()).slice(0, n);
}

test('playing a song from a list starts the audio, and pause stops it', async ({ page }) => {
  await open(page);
  const [first] = await titles(page, 1);
  await unrankedRows(page).first().getByRole('button', { name: `Play ${first}` }).click();

  await expect(nowPlaying(page)).toContainText(first);
  await expect(player(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(() => audioPlaying(page)).toBe(true);

  await player(page).getByRole('button', { name: 'Pause' }).click();
  await expect(player(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect.poll(() => audioPlaying(page)).toBe(false);
});

test('next and previous move through the list the song was played from', async ({ page }) => {
  await open(page);
  const [a, b, c] = await titles(page, 3);
  await unrankedRows(page).first().getByRole('button', { name: `Play ${a}` }).click();
  await expect(nowPlaying(page)).toContainText(a);

  await player(page).getByRole('button', { name: 'Next song' }).click();
  await expect(nowPlaying(page)).toContainText(b);
  await player(page).getByRole('button', { name: 'Next song' }).click();
  await expect(nowPlaying(page)).toContainText(c);
  // Under 3 s in, so Previous goes back a song rather than to the start.
  await player(page).getByRole('button', { name: 'Previous song' }).click();
  await expect(nowPlaying(page)).toContainText(b);
});

test('shuffle starts off, repeat starts on, and both are toggle buttons', async ({ page }) => {
  await open(page);
  for (const [name, start] of [['Shuffle', 'false'], ['Repeat', 'true']] as const) {
    const button = player(page).getByRole('button', { name });
    const flipped = start === 'true' ? 'false' : 'true';
    await expect(button).toHaveAttribute('aria-pressed', start);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', flipped);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', start);
  }
});

test('the queue shows what plays next, and "Play next" puts a song at the front', async ({ page }) => {
  await open(page);
  const [a, b, , d] = await titles(page, 4);
  await unrankedRows(page).first().getByRole('button', { name: `Play ${a}` }).click();

  await player(page).getByRole('button', { name: 'Queue' }).click();
  await expect(dialog(page)).toHaveAccessibleName('Queue');
  await expect(dialog(page).getByText(`Playing after “${a}”.`)).toBeVisible();
  await expect(dialog(page).locator('.row-title').first()).toHaveText(b);
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  await unrankedRows(page).nth(3).getByRole('button', { name: `More actions for ${d}` }).click();
  await dialog(page).getByRole('button', { name: 'Play next' }).click();
  await expect(dialog(page)).toHaveCount(0);

  await player(page).getByRole('button', { name: 'Queue' }).click();
  await expect(dialog(page).locator('.row-title').first()).toHaveText(d);
  await expect(dialog(page).locator('.row-title').nth(1)).toHaveText(b);
});

test('with shuffle on, the queue says its order will vary', async ({ page }) => {
  await open(page);
  await player(page).getByRole('button', { name: 'Shuffle' }).click();
  await player(page).getByRole('button', { name: 'Queue' }).click();
  await expect(dialog(page).getByText('Shuffle is on, so the order below will vary.')).toBeVisible();
});

test('a song Deezer has no preview for is skipped with a message', async ({ page }) => {
  // Registered after the shared stubs, so it takes precedence: no song has a preview.
  await page.route('**/api/preview/**', (route) => route.fulfill({ json: { url: null } }));
  await open(page);
  const [first] = await titles(page, 1);
  await unrankedRows(page).first().getByRole('button', { name: `Play ${first}` }).click();
  await expect(playerStatus(page)).toContainText('No preview for');
});

test('a preview the server could not look up asks to try again', async ({ page }) => {
  await page.route('**/api/preview/**', (route) => route.fulfill({ status: 503, json: { error: 'preview lookup failed' } }));
  await open(page);
  const [first] = await titles(page, 1);
  await unrankedRows(page).first().getByRole('button', { name: `Play ${first}` }).click();
  await expect(playerStatus(page)).toHaveText('Could not load the preview. Check your connection and press play to try again.');
  await expect(player(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});

test.describe('keyboard shortcuts', () => {
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

  test('Space plays and pauses', async ({ page }) => {
    await open(page);
    await page.locator('body').click({ position: { x: 5, y: 5 } }); // nothing focused
    await page.keyboard.press('Space');
    await expect(player(page).getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect.poll(() => audioPlaying(page)).toBe(true);
    await page.keyboard.press('Space');
    await expect(player(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

  test('Ctrl/Cmd + arrows skip songs and change the volume', async ({ page }) => {
    await open(page);
    const [a, b] = await titles(page, 2);
    await unrankedRows(page).first().getByRole('button', { name: `Play ${a}` }).click();
    await expect(nowPlaying(page)).toContainText(a);

    await page.keyboard.press(`${mod}+ArrowRight`);
    await expect(nowPlaying(page)).toContainText(b);
    await page.keyboard.press(`${mod}+ArrowLeft`);
    await expect(nowPlaying(page)).toContainText(a);

    const volume = player(page).getByRole('slider', { name: 'Volume' });
    const before = Number(await volume.inputValue());
    await page.keyboard.press(`${mod}+ArrowDown`);
    await expect(volume).toHaveValue(String(before - 10));
    await page.keyboard.press(`${mod}+Shift+ArrowDown`); // mute
    await expect(volume).toHaveValue('0');
    await page.keyboard.press(`${mod}+Shift+ArrowDown`); // unmute
    await expect(volume).toHaveValue(String(before - 10));
  });

  test('Ctrl/Cmd + S and R toggle shuffle and repeat', async ({ page }) => {
    await open(page);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press(`${mod}+s`);
    await expect(player(page).getByRole('button', { name: 'Shuffle' })).toHaveAttribute('aria-pressed', 'true');
    // Repeat starts on. (Ctrl+R must not reload the page either: the toggle would be lost.)
    await page.keyboard.press(`${mod}+r`);
    await expect(player(page).getByRole('button', { name: 'Repeat' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('typing in search does not trigger shortcuts', async ({ page }) => {
    await open(page);
    const search = page.getByRole('searchbox', { name: 'Search songs and artists' });
    await search.click();
    await search.pressSequentially('the cure');
    await expect(search).toHaveValue('the cure');
    await expect(player(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.keyboard.press(`${mod}+s`);
    await expect(player(page).getByRole('button', { name: 'Shuffle' })).toHaveAttribute('aria-pressed', 'false');
  });
});
