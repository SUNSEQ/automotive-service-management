import { expect, type Page } from '@playwright/test';

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com';
const SEED_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe-Admin-1';
const E2E_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'E2E-Admin-Pass-1';

async function submitLogin(page: Page, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Logs in as the seeded admin and ends on /customers. Works whichever spec runs first on a
 * fresh stack: the first one completes the forced password change from the seed password to
 * E2E_ADMIN_PASSWORD; later ones find the seed password rejected and use E2E_ADMIN_PASSWORD.
 */
export async function loginAsAdmin(page: Page): Promise<void> {
  await submitLogin(page, SEED_PASSWORD);

  const rejected = page.getByText('Invalid email or password');
  const forcedChange = page.getByRole('heading', { name: 'Change password' });
  const customers = page.getByRole('heading', { name: 'Customers' });
  await expect(forcedChange.or(customers).or(rejected).first()).toBeVisible();

  if (await forcedChange.isVisible()) {
    await page.getByLabel('Current password').fill(SEED_PASSWORD);
    await page.getByLabel('New password (min 12 characters)').fill(E2E_PASSWORD);
    await page.getByRole('button', { name: 'Change password' }).click();
  } else if (await rejected.isVisible()) {
    await submitLogin(page, E2E_PASSWORD);
  }
  await expect(page).toHaveURL(/\/customers$/);
  await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible();
}
