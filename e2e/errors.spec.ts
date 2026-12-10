import type { Page } from '@playwright/test';
import { dialog, expect, goTo, open, playerStatus, test } from './helpers';

/* When the API fails: the user is told, and can recover where that makes sense. */

const feedCards = (page: Page) => page.locator('ol.feed > li');

test('the feed reports a failed page and "Try again" recovers', async ({ page }) => {
  await open(page);
  await goTo(page, 'Recommendations');
  await expect(feedCards(page).first()).toBeVisible({ timeout: 15_000 });
  const before = await feedCards(page).count();

  // Every later page fails until the route is removed.
  await page.route('**/api/recommendations/feed**', (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  const more = page.getByRole('button', { name: 'Load more' });
  if (await more.isVisible()) await more.click();
  await expect(page.getByText('Could not load more songs.')).toBeVisible({ timeout: 15_000 });

  await page.unroute('**/api/recommendations/feed**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => feedCards(page).count(), { timeout: 15_000 }).toBeGreaterThan(before);
  await expect(page.getByText('Could not load more songs.')).toHaveCount(0);
});

test('a playlist that cannot be generated says the server could not be reached', async ({ page }) => {
  await page.route('**/api/recommendations?**', (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  await open(page);
  await goTo(page, 'Recommendations');
  await page.getByRole('button', { name: 'A playlist' }).click();
  await page.getByRole('button', { name: 'Generate playlist' }).click();
  await expect(playerStatus(page)).toHaveText('Could not reach the Crate API server.');
  await expect(page.getByRole('button', { name: 'Generate playlist' })).toBeEnabled();
});

test('Home still offers a pick when the recommender fails', async ({ page }) => {
  await page.route('**/api/recommendations?**', (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  await open(page);
  const pick = page.locator('section.panel', { hasText: 'Picked for you' });
  await expect(pick.locator('.feature-title')).toBeVisible();
  // A local fallback, so no "Another pick" (that would ask the failing server again).
  await expect(pick.getByRole('button', { name: 'Another pick' })).toHaveCount(0);
  await expect(pick.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});

test('a rating that fails to save tells the user', async ({ page }) => {
  await page.route('**/api/me/ratings/**', (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  await open(page);
  await page.getByRole('button', { name: 'Start ranking' }).click();
  await dialog(page).getByRole('button', { name: /Loved it/ }).click();
  await expect(playerStatus(page)).toHaveText('Could not save your changes.');
});
