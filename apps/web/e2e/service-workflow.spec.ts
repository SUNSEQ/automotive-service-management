import { expect, test } from '@playwright/test';
import { loginAsAdmin } from './admin-login';

const run = Date.now().toString(36);

test('service workflow: estimate, approve, re-approve, complete, print', async ({ page }) => {
  await loginAsAdmin(page);

  // 1. Customer and vehicle, then a work order from the vehicle row.
  await page.getByRole('button', { name: 'New customer' }).click();
  const customerDialog = page.getByRole('dialog');
  await customerDialog.getByLabel('First name').fill('Wanda');
  await customerDialog.getByLabel('Last name').fill(`Workflow-${run}`);
  await customerDialog.getByLabel('Phone').fill('555-0199');
  await customerDialog.getByRole('button', { name: 'Save customer' }).click();
  await expect(page.getByRole('heading', { name: `Wanda Workflow-${run}` })).toBeVisible();

  await page.getByRole('button', { name: 'Add vehicle' }).click();
  const vehicleDialog = page.getByRole('dialog');
  await vehicleDialog.getByLabel('Year').fill('2015');
  await vehicleDialog.getByLabel('Make').fill('Toyota');
  await vehicleDialog.getByLabel('Model').fill('Camry');
  await vehicleDialog.getByLabel('License plate').fill(`WF${run}`.toUpperCase());
  await vehicleDialog.getByRole('button', { name: 'Save vehicle' }).click();
  await expect(page.getByRole('cell', { name: `WF${run}`.toUpperCase() })).toBeVisible();

  await page.getByRole('link', { name: 'New work order' }).click();
  await expect(page.getByRole('heading', { name: 'New work order' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Vehicle' })).toHaveValue(
    `2015 Toyota Camry \u00b7 ${`WF${run}`.toUpperCase()}`,
  );
  await page.getByLabel('Mileage in').fill('42000');
  await page.getByLabel('Complaint').fill('Brakes squeal');
  await page.getByRole('button', { name: 'Create work order' }).click();

  await expect(page).toHaveURL(/\/work-orders\/[0-9a-f-]{36}$/);
  const number = page.getByRole('heading', { level: 2 });
  await expect(number).toHaveText(/^[A-Z]{2,4}-\d{4,}$/);
  const badge = page.locator('.mantine-Badge-root').first();
  await expect(badge).toHaveText('Estimate');

  // 2. Job with a labor line and a part line.
  await page.getByRole('button', { name: 'Add job' }).click();
  await page.getByLabel('Job title').fill('Front brakes');
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect(page.getByRole('heading', { name: 'Front brakes' })).toBeVisible();

  await page.getByRole('button', { name: 'Add labor' }).click();
  await page.getByLabel('Labor description').fill('Replace pads');
  await page.getByLabel('Hours').fill('1.5');
  await page.getByLabel('Rate').fill('95.00');
  await page.getByRole('button', { name: 'Save labor line' }).click();
  await expect(page.getByRole('cell', { name: 'Replace pads' })).toBeVisible();

  await page.getByRole('button', { name: 'Add part' }).click();
  await page.getByLabel('Part description').fill('Brake pads');
  await page.getByLabel('Quantity').fill('2');
  await page.getByLabel('Cost').fill('10.00');
  await page.getByLabel('Price').fill('24.99');
  await page.getByRole('button', { name: 'Save part line' }).click();
  await expect(page.getByRole('cell', { name: 'Brake pads' })).toBeVisible();

  // 142.50 + 49.98 = 192.48 (seeded location has 0% tax)
  await expect(page.getByTestId('total-total')).toHaveText('$192.48');

  // 3. Approve.
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(badge).toHaveText('Approved');

  // 4. Raising the total after approval needs the customer's re-approval.
  await page.getByRole('button', { name: 'Add part' }).click();
  await page.getByLabel('Part description').fill('Brake clips');
  await page.getByLabel('Quantity').fill('1');
  await page.getByLabel('Cost').fill('2.00');
  await page.getByLabel('Price').fill('5.00');
  await page.getByRole('button', { name: 'Save part line' }).click();
  await expect(page.getByTestId('total-total')).toHaveText('$197.48');
  const approveChanges = page.getByRole('button', { name: 'Customer approved changes' });
  await expect(approveChanges).toBeVisible();
  await approveChanges.click();
  await expect(approveChanges).toBeHidden();

  // 5. Start work, then complete.
  await page.getByRole('button', { name: 'Start work' }).click();
  await expect(badge).toHaveText('In progress');
  await page.getByRole('button', { name: 'Complete' }).click();
  await expect(badge).toHaveText('Completed');

  // 6. The estimate opens as a PDF in a new tab.
  const popupPromise = page.waitForEvent('popup');
  const pdfResponse = page.context().waitForEvent('response', {
    predicate: (r) => r.url().includes('/estimate.pdf'),
  });
  await page.getByRole('link', { name: 'Print estimate' }).click();
  await popupPromise;
  const response = await pdfResponse;
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('application/pdf');
});
