import type { Page } from '@playwright/test';
import { expect, likeArtists, open, test } from './helpers';

/* The profile page and the social panels (light: with sign-in off there is one local user). */

const stat = (page: Page, label: string) => page.locator('.stat', { hasText: label }).locator('.stat-n');

async function openProfile(page: Page) {
  await page.getByRole('button', { name: 'Your profile' }).click();
  await expect(page).toHaveTitle('Your profile · Crate');
}

test('a new user has empty stats', async ({ page }) => {
  await open(page);
  await openProfile(page);
  await expect(stat(page, 'Artists ranked')).toHaveText('0');
  await expect(stat(page, 'Playlists')).toHaveText('0');
});

test('ranked artists show in the stats and the top three', async ({ page, request }) => {
  const names = await likeArtists(request, 4);
  await open(page);
  await openProfile(page);
  await expect(stat(page, 'Artists ranked')).toHaveText('4');

  const top = page.locator('section.list', { has: page.getByRole('heading', { name: 'Top artists' }) });
  await expect(top.locator('.row-title')).toHaveText(names.slice(0, 3));
  await top.getByRole('button', { name: 'Full ranking' }).click();
  await expect(page.getByRole('button', { name: 'Artists', pressed: true })).toBeVisible();
});

test('the profile tabs switch what is shown', async ({ page }) => {
  await open(page);
  await openProfile(page);
  const tabs = page.locator('.segmented').last();
  await expect(tabs.getByRole('button', { name: 'Activity' })).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Taste profile', 'Playlists', 'Activity']) {
    await tabs.getByRole('button', { name }).click();
    await expect(tabs.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
  }
});

test('the social panels open from the top bar and close again', async ({ page }) => {
  await open(page);
  for (const name of ["Friends' activity", 'Listening activity']) {
    const toggle = page.getByRole('button', { name, exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const panel = page.getByRole('complementary', { name });
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  }
});

test('with nobody followed, the activity panel explains how to follow people', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: "Friends' activity", exact: true }).click();
  await expect(page.getByText('Follow people from Listening activity to see what they rank.')).toBeVisible();
});
