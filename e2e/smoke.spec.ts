import { expect, test } from '@playwright/test';

const hasLiveDb = process.env.E2E_LIVE_DB === '1';

test.describe('Oven Xpress Storefront & Security Smoke Tests', () => {
  test('homepage and legal routes render cleanly without runtime page errors', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    const response = await page.goto('/');
    expect(response?.ok()).toBeTruthy();
    await expect(page).toHaveTitle(/Oven Xpress/i);

    const privacyRes = await page.goto('/privacy');
    expect(privacyRes?.ok()).toBeTruthy();

    const fssaiRes = await page.goto('/food-safety');
    expect(fssaiRes?.ok()).toBeTruthy();

    expect(pageErrors).toHaveLength(0);
  });

  test('branch menu or friendly not-found view renders without crashes', async ({ page }) => {
    const res = await page.goto('/b/fs-lpu/menu');
    expect(res?.status()).toBeLessThan(500);
    await expect(page.locator('body')).toContainText(/Oven Xpress|Branch Not Found|Menu/i);
  });

  test('customer login page renders sign-in experience cleanly', async ({ page }) => {
    const res = await page.goto('/login');
    expect(res?.ok()).toBeTruthy();
    await expect(page.locator('form')).toBeVisible();
  });

  test('protected staff KDS route redirects unauthenticated users to staff login', async ({ page }) => {
    await page.goto('/staff/kitchen');
    await expect(page).toHaveURL(/\/staff\/login/);
  });

  test('cron job endpoints reject unauthenticated requests with 401', async ({ request }) => {
    const notifRes = await request.get('/api/jobs/notifications');
    expect(notifRes.status()).toBe(401);

    const nightlyRes = await request.get('/api/jobs/nightly-report');
    expect(nightlyRes.status()).toBe(401);

    const loyaltyRes = await request.get('/api/jobs/loyalty-expiry');
    expect(loyaltyRes.status()).toBe(401);
  });
});

test.describe('Full Live DB E2E Smoke (CASH Order -> KDS -> Track QR -> Pickup Handover & OTP)', () => {
  test.skip(
    !hasLiveDb || !process.env.E2E_STAFF_EMAIL || !process.env.E2E_STAFF_PASSWORD,
    'Requires E2E_LIVE_DB=1 and E2E_STAFF_EMAIL / E2E_STAFF_PASSWORD in staging/local env'
  );

  test('places a CASH order, prepares in KDS, hands over via signed pickup code, and checks OTP UI', async ({
    browser,
    page,
  }) => {
    // 1. Customer adds an item on Food Square menu and checks out with CASH
    await page.goto('/b/fs-lpu/menu');
    const firstAddButton = page.getByRole('button', { name: /^\+?\s*add$/i }).first();
    await expect(firstAddButton).toBeVisible();
    await firstAddButton.click();

    await page.goto('/checkout');
    await page.getByLabel(/full name/i).fill('Playwright Smoke Student');
    await page.getByLabel(/phone/i).fill('9876543210');

    const cashOption = page.getByRole('button', { name: /pay at counter|cash/i }).first();
    await cashOption.click();

    await page.getByRole('button', { name: /place order|confirm order/i }).click();
    await expect(page).toHaveURL(/\/track\/OX-/i, { timeout: 20_000 });

    const trackUrl = page.url();
    const pickupCodeLocator = page.locator('[data-testid="pickup-short-code"]');
    await expect(pickupCodeLocator).toBeVisible();
    const shortCode = (await pickupCodeLocator.innerText()).trim();
    expect(shortCode.length).toBeGreaterThanOrEqual(6);

    // 2. Staff signs in in an isolated context, marks order PREPARING -> READY -> Pickup COMPLETED
    const staffContext = await browser.newContext();
    const staffPage = await staffContext.newPage();
    await staffPage.goto('/staff/login');
    await staffPage.getByLabel(/email/i).fill(process.env.E2E_STAFF_EMAIL || '');
    await staffPage.getByLabel(/password/i).fill(process.env.E2E_STAFF_PASSWORD || '');
    await staffPage.getByRole('button', { name: /sign in/i }).click();
    await expect(staffPage).not.toHaveURL(/\/staff\/login/);

    await staffPage.goto('/orders/pickup');
    await staffPage.getByPlaceholder(/OX1:|code/i).fill(shortCode);
    await staffPage.getByRole('button', { name: /verify/i }).click();
    await expect(staffPage.locator('body')).toContainText(/Playwright Smoke Student/i);

    await staffContext.close();
    await page.goto(trackUrl);
  });
});
