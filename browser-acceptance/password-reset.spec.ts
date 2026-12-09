import { expect, test } from '@playwright/test';

const api = 'http://127.0.0.1:4021';
const email = 'reset-owner@example.test';
const oldPassword = 'Synthetic-browser-password-26!';
const newPassword = 'Synthetic-browser-password-94!';
const expiredPassword = 'Synthetic-expired-password-95!';

async function requestReset(page: import('@playwright/test').Page, address: string) {
  await page.goto('/forgot-password');
  await page.getByLabel(/email address/i).fill(address);
  await page.getByRole('button', { name: /send reset link/i }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  return page.getByText(/if an account exists for that address/i).innerText();
}

async function submitPasswordReset(page: import('@playwright/test').Page, password: string) {
  await page.getByRole('textbox', { name: 'New password', exact: true }).fill(password);
  await page.getByRole('textbox', { name: 'Confirm new password', exact: true }).fill(password);
  const response = page.waitForResponse(
    (response) => response.url().endsWith('/v1/auth/password/reset') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: /update password/i }).click();
  return response;
}

test('password reset email journey completes and rejects reused or expired links', async ({ page, browser, request }) => {
  const knownResponse = await requestReset(page, email);
  const unknownPage = await browser.newPage();
  const unknownResponse = await requestReset(unknownPage, `missing-${Date.now()}@example.test`);
  expect(unknownResponse).toBe(knownResponse);
  await unknownPage.close();

  const queued = await request.post(`${api}/__test__/process-outbox`, { data: {} });
  expect(queued.ok(), `outbox test fixture returned HTTP ${queued.status()}`).toBeTruthy();
  const queuedBody = await queued.json();
  expect(queuedBody.processed).toBe(true);
  const mailboxResponse = await request.get(`${api}/__test__/reset-message`);
  const firstLink = (await mailboxResponse.json()).link as string | null;
  expect(firstLink).toMatch(/^http:\/\/127\.0\.0\.1:4191\/reset-password\?token=/);

  await page.goto(firstLink!);
  const successResponse = await submitPasswordReset(page, newPassword);
  expect(successResponse.status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel(/email address/i).fill(email);
  await page.getByRole('textbox', { name: /password/i }).fill(newPassword);
  const newLogin = page.waitForResponse(
    (response) => response.url().endsWith('/v1/auth/login') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: /sign in/i }).click();
  expect((await newLogin).status()).toBe(200);
  await expect(page).toHaveURL(/\/dashboard$/);

  const reusedPage = await browser.newPage();
  await reusedPage.goto(firstLink!);
  const reusedResponse = await submitPasswordReset(reusedPage, 'Synthetic-reused-password-96!');
  expect(reusedResponse.status()).toBe(401);
  await expect(reusedPage.getByText(/reset token is invalid or expired/i)).toBeVisible();
  await reusedPage.close();

  const secondLinkConfirmation = await requestReset(page, email);
  expect(secondLinkConfirmation).toBe(knownResponse);
  const secondQueued = await request.post(`${api}/__test__/process-outbox`, { data: {} });
  expect(secondQueued.ok(), `outbox test fixture returned HTTP ${secondQueued.status()}`).toBeTruthy();
  expect((await secondQueued.json()).processed).toBe(true);
  const secondMailbox = await request.get(`${api}/__test__/reset-message`);
  const expiredLink = (await secondMailbox.json()).link as string | null;
  expect(expiredLink).toMatch(/^http:\/\/127\.0\.0\.1:4191\/reset-password\?token=/);
  const expireResponse = await request.post(`${api}/__test__/expire-latest-reset`, { data: {} });
  expect((await expireResponse.json()).expired).toBe(true);

  await page.goto(expiredLink!);
  const expiredReset = await submitPasswordReset(page, expiredPassword);
  expect(expiredReset.status()).toBe(401);
  await expect(page.getByText(/reset token is invalid or expired/i)).toBeVisible();

  const oldLoginPage = await browser.newPage();
  await oldLoginPage.goto('/login');
  await oldLoginPage.getByLabel(/email address/i).fill(email);
  await oldLoginPage.getByRole('textbox', { name: /password/i }).fill(oldPassword);
  const oldLogin = oldLoginPage.waitForResponse(
    (response) => response.url().endsWith('/v1/auth/login') && response.request().method() === 'POST',
  );
  await oldLoginPage.getByRole('button', { name: /sign in/i }).click();
  expect((await oldLogin).status()).toBe(401);
  await oldLoginPage.close();
});
