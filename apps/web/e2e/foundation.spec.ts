import { expect, test, type Page } from '@playwright/test';

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe-Admin-1';
const ADMIN_NEW_PASSWORD = 'Admin-New-Password-1';

const run = Date.now().toString(36);
const ADVISOR_EMAIL = `advisor-${run}@example.com`;
const ADVISOR_TEMP_PASSWORD = 'Advisor-Temp-Pass-1';
const ADVISOR_NEW_PASSWORD = 'Advisor-New-Password-1';

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function changePassword(page: Page, current: string, next: string) {
  await expect(page).toHaveURL(/\/change-password$/);
  await page.getByLabel('Current password').fill(current);
  await page.getByLabel('New password (min 12 characters)').fill(next);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page).toHaveURL(/\/customers$/);
  await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible();
}

test('foundation flow: admin setup, advisor works customers, access control', async ({ page }) => {
  // 1. Seeded admin is forced to change password, then lands on Customers.
  await login(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await changePassword(page, ADMIN_PASSWORD, ADMIN_NEW_PASSWORD);

  // 2. Admin creates location North (NO) and an advisor assigned to it.
  await page.goto('/admin/locations');
  await page.getByRole('button', { name: 'New location' }).click();
  const locationDialog = page.getByRole('dialog');
  await locationDialog.getByLabel('Name').fill('North');
  await locationDialog.getByLabel('Code').fill('NO');
  await locationDialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'North', exact: true })).toBeVisible();

  await page.goto('/admin/users');
  await page.getByRole('button', { name: 'New user' }).click();
  const userDialog = page.getByRole('dialog');
  await userDialog.getByLabel('Name').fill('Ann Advisor');
  await userDialog.getByLabel('Email').fill(ADVISOR_EMAIL);
  await userDialog.getByLabel('Role').selectOption('ADVISOR');
  await userDialog.locator('.mantine-MultiSelect-input').click();
  await page.getByRole('option', { name: 'North (NO)' }).click();
  await userDialog.getByLabel('Temporary password').fill(ADVISOR_TEMP_PASSWORD);
  await userDialog.getByRole('button', { name: 'Create user' }).click();
  await expect(page.getByRole('cell', { name: ADVISOR_EMAIL })).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  // 3. Advisor logs in, changes password, creates Jane Smith with a vehicle.
  await login(page, ADVISOR_EMAIL, ADVISOR_TEMP_PASSWORD);
  await changePassword(page, ADVISOR_TEMP_PASSWORD, ADVISOR_NEW_PASSWORD);

  await page.getByRole('button', { name: 'New customer' }).click();
  const customerDialog = page.getByRole('dialog');
  await customerDialog.getByLabel('First name').fill('Jane');
  await customerDialog.getByLabel('Last name').fill('Smith');
  await customerDialog.getByLabel('Phone').fill('555-0100');
  await customerDialog.getByRole('button', { name: 'Save customer' }).click();
  await expect(page.getByRole('heading', { name: 'Jane Smith' })).toBeVisible();

  await page.getByRole('button', { name: 'Add vehicle' }).click();
  const vehicleDialog = page.getByRole('dialog');
  await vehicleDialog.getByLabel('VIN').fill('1HGCM82633A004352');
  await vehicleDialog.getByLabel('Year').fill('2003');
  await vehicleDialog.getByLabel('Make').fill('Honda');
  await vehicleDialog.getByLabel('Model').fill('Accord');
  await vehicleDialog.getByLabel('License plate').fill('ABC123');
  await vehicleDialog.getByRole('button', { name: /^(Save|Add)/ }).click();
  await expect(page.getByRole('cell', { name: 'ABC123' })).toBeVisible();

  // 4. Searching by plate finds Jane; opening her shows the vehicle.
  await page.goto('/customers');
  await page.getByPlaceholder('Search by name, phone, email, plate or VIN').fill('abc123');
  const row = page.getByRole('row', { name: /Jane Smith/ });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByRole('heading', { name: 'Jane Smith' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '1HGCM82633A004352' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'ABC123' })).toBeVisible();

  // 5. Advisor cannot reach admin pages.
  await page.goto('/admin/users');
  await expect(page.getByText("You don't have access to this page")).toBeVisible();
});
