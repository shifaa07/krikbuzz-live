import { test, expect } from '@playwright/test';

test.describe('Krikbuzz Live — Full E2E Smoke Suite', () => {
  test('renders Live Match Centre with real MongoDB data', async ({ page }) => {
    await page.goto('/matches/demo');
    await expect(page.getByRole('heading', { name: /CRICKET SCOREBOARD/i })).toBeVisible();
    await expect(page.getByText('INDIA').first()).toBeVisible();
    await expect(page.getByText('AUSTRALIA').first()).toBeVisible();
    await expect(page.getByText('RECENT BALLS')).toBeVisible();
    await expect(page.getByText('PARTNERSHIP')).toBeVisible();
    await expect(page.getByText('MATCH INFO')).toBeVisible();
  });

  test('navigates across Predictions, Leaderboard, Fan Chat, and Ask the Match', async ({ page }) => {
    await page.goto('/predictions');
    await expect(page.getByRole('heading', { name: /Over Predictions/i })).toBeVisible();

    await page.goto('/leaderboard');
    await expect(page.getByRole('heading', { name: /Live Leaderboard/i })).toBeVisible();

    await page.goto('/chat');
    await expect(page.getByRole('heading', { name: /Live Fan Chat/i })).toBeVisible();

    await page.goto('/ask');
    await expect(page.getByRole('heading', { name: /Ask the Match/i })).toBeVisible();
  });

  test('renders login/register forms and protects /admin', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel(/Email/i)).toBeVisible();
    await expect(page.getByLabel(/Password/i)).toBeVisible();

    await page.goto('/register');
    await expect(page.getByLabel(/Username/i)).toBeVisible();

    await page.goto('/admin');
    await expect(page.getByText(/Admin Access Required/i)).toBeVisible();
  });
});
