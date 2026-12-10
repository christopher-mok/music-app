import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';

/*
 * Shared setup for the browser tests.
 *
 * Import `test` and `expect` from here, not from @playwright/test: this `test`
 * runs two things before every test, automatically:
 *  - resets the saved user, so tests never see each other's ratings or playlists
 *    (the API keeps one in-memory user for the whole run);
 *  - answers the Deezer-backed requests (cover art, song previews) itself, so
 *    tests are fast, work offline, and don't depend on Deezer's rate limits.
 */

/** Where the stubbed preview requests point. Served by `stubNetwork`, never by the real servers. */
const SILENCE = '/__e2e__/silence.wav';

/** A WAV file of silence: 8 kHz, 8-bit mono. 30 s by default, like a real preview. */
export function silentWav(seconds = 30): Buffer {
  const rate = 8000;
  const samples = rate * seconds;
  const wav = Buffer.alloc(44 + samples, 128); // 128 is silence for 8-bit PCM
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); // fmt chunk size
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28); // bytes per second
  wav.writeUInt16LE(1, 32); // block align
  wav.writeUInt16LE(8, 34); // bits per sample
  wav.write('data', 36);
  wav.writeUInt32LE(samples, 40);
  return wav;
}

const SILENT_PREVIEW = silentWav();

/** No pictures (initials show instead), and every preview is 30 s of silence. */
export async function stubNetwork(page: Page) {
  // The player's <audio> is never added to the page, so remember it when it plays.
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      (window as unknown as { __e2eAudio: HTMLMediaElement }).__e2eAudio = this;
      return play.call(this);
    };
  });
  await page.route('**/api/art/track/**', (route) => route.fulfill({ json: { url: null } }));
  await page.route('**/api/art/artist/**', (route) => route.fulfill({ json: { url: null } }));
  await page.route('**/api/preview/**', (route) => route.fulfill({ json: { url: SILENCE } }));
  await page.route(`**${SILENCE}`, (route) =>
    route.fulfill({ body: SILENT_PREVIEW, contentType: 'audio/wav', headers: { 'Access-Control-Allow-Origin': '*' } }),
  );
}

export const test = base.extend<{ cleanSlate: void }>({
  cleanSlate: [
    async ({ page, request }, use) => {
      const res = await request.delete('/api/me');
      expect(res.ok(), 'resetting the test user').toBe(true);
      await stubNetwork(page);
      await use();
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Save ratings straight to the API (faster than ranking through the UI), as if
 * the user loved the `n` most popular artists. Call before `open`. Returns their names.
 * Three liked artists is the least the recommender personalises from.
 */
export async function likeArtists(request: APIRequestContext, n = 3): Promise<string[]> {
  const seed = await (await request.get('/api/seed')).json();
  const artists = (seed.artists as { id: string; name: string }[]).slice(0, n);
  expect(artists, 'popular artists from /api/seed').toHaveLength(n);
  const elo = Object.fromEntries(artists.map((a, i) => [a.id, 1900 - i * 20])); // all in "Loved it"
  const res = await request.put('/api/me/ratings/artists', { data: { elo } });
  expect(res.ok(), 'saving artist ratings').toBe(true);
  return artists.map((a) => a.name);
}

/** Load the app and wait until the user's data is in. */
export async function open(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Loading your crate…')).toHaveCount(0, { timeout: 15_000 });
}

/** The sidebar navigation (wide screens). */
export const nav = (page: Page) => page.getByRole('navigation', { name: 'Main', exact: true });

/** Go to one of the sidebar screens and wait for it to be current. */
export async function goTo(page: Page, name: 'Home' | 'Recommendations' | 'Ratings' | 'Playlists') {
  const button = nav(page).getByRole('button', { name });
  await button.click();
  await expect(button).toHaveAttribute('aria-current', 'page');
}

export const player = (page: Page) => page.getByRole('contentinfo', { name: 'Player' });

/** Title of the song in the player bar. */
export const nowPlaying = (page: Page) => player(page).locator('.row-title').first();

/** The player's status line: artist and source, or a short message (toast). */
export const playerStatus = (page: Page) => player(page).getByRole('status');

/** Whether the player's audio element is actually playing (not just showing a Pause button). */
export const audioPlaying = (page: Page) =>
  page.evaluate(() => {
    const el = (window as unknown as { __e2eAudio?: HTMLMediaElement }).__e2eAudio;
    return !!el && !el.paused;
  });

export const dialog = (page: Page) => page.getByRole('dialog');

/** Wait until the app's debounced autosave (400 ms) has reached the server. */
export async function waitForSave(page: Page, path: string | RegExp) {
  await page.waitForResponse((r) => r.request().method() === 'PUT' && (typeof path === 'string' ? r.url().includes(path) : path.test(r.url())));
}
