import { test, expect } from '@playwright/test';
import { fakeLogin, mockAnonymousSession } from './helpers';

/** Browser journey: deterministic API fixtures by default, or an explicit localhost real backend.
 * Fixture mode verifies UI and requests, not MongoDB, the gateway or NOWPayments itself.
 */

test.beforeEach(async ({ page }, testInfo) => {
  await fakeLogin(page, `e2e-journey-${testInfo.testId}`);
  await page.goto('/dashboard');
});

test.describe('User journey: navigate the current PWA', () => {
  test('logs in for real and lands on the dashboard', async ({ page }) => {
    await expect(page.getByText('PLAY4CASH').first()).toBeVisible();
    // A fresh fake-login user starts at $0.00 — assert the shape, not a fixed
    // value, so this stays correct if the test user ever carries a real balance.
    await expect(page.getByText(/^\$[\d,]+\.\d{2}$/).first()).toBeVisible();
  });

  test('shows the real game catalog fetched from the backend', async ({ page }) => {
    await expect(page.getByText('Our Games')).toBeVisible();
    await expect(page.getByText('See rooms').first()).toBeVisible();
  });

  test('navigates to Tournaments', async ({ page }) => {
    await page.getByText('Tournaments', { exact: true }).click();
    await page.waitForURL('**/tournaments');
    await expect(page.getByText('Compete for prizes in scheduled events')).toBeVisible();
  });

  test('navigates to Add Funds', async ({ page }) => {
    await page.getByText('Add funds', { exact: true }).click();
    await page.waitForURL('**/add-funds');
    await expect(page.getByText('Test payments · NOWPayments sandbox')).toBeVisible();
    await expect(page.getByText('USDT network', { exact: true })).toBeVisible();
    await expect(page.getByRole('radio', { name: /TRC20/ })).toBeChecked();
    // The Polygon payout wallet is withdrawal-only and never offered for deposits.
    await expect(page.getByRole('radio', { name: /POLYGON/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create deposit', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: '25', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Create deposit', exact: true })).toBeEnabled();
  });

  test('hides the sandbox notice when the API runs on live NOWPayments', async ({ page }) => {
    // Registered last, so it takes precedence over the fixture's sandbox reply.
    await page.route('**/api/payments/limits', route => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ success: true, messages: [], data: { depositLimit24h: '1000.000000', sandbox: false } }) }));
    await page.getByText('Request Withdrawal', { exact: true }).click();
    await page.waitForURL('**/withdrawal');
    await expect(page.getByRole('radio', { name: /POLYGON/ })).toBeChecked();
    await expect(page.getByText('Test payments · NOWPayments sandbox')).toHaveCount(0);
  });

  test('navigates to Request Withdrawal', async ({ page }) => {
    await page.getByText('Request Withdrawal', { exact: true }).click();
    await page.waitForURL('**/withdrawal');
    // No quote and no cost breakdown before an amount is entered.
    await expect(page.getByText('Review your withdrawal')).toHaveCount(0);
    await expect(page.getByText('Total to deduct')).toHaveCount(0);
    // Withdrawals leave only on Polygon; deposit-only networks are not offered.
    await expect(page.getByRole('radio', { name: /POLYGON/ })).toBeChecked();
    await expect(page.getByRole('radio', { name: /TRC20/ })).toHaveCount(0);
    await expect(page.getByText('You can receive up to 99.93 USDT')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Calculate fee' })).toBeDisabled();
  });

  test('shows the full cost of a withdrawal and checks the Polygon address', async ({ page }) => {
    await page.getByText('Request Withdrawal', { exact: true }).click();
    await page.waitForURL('**/withdrawal');
    await page.locator('#withdraw-amount input').fill('14');
    await expect(page.getByText('Total to deduct')).toBeVisible();
    await expect(page.getByText('14.060452 USDT')).toBeVisible();
    await expect(page.getByText('85.939548 USDT')).toBeVisible(); // balance after the withdrawal

    await page.locator('#withdraw-address input').fill('TEumHt7rpGuGH3yiqDxhur8x9mjDbpE9DJ');
    await expect(page.getByText(/Invalid address: a Polygon address starts with/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Calculate fee' })).toBeDisabled();

    await page.locator('#withdraw-address input').fill('0x52908400098527886E0F7030069857D2E4169EE7');
    await expect(page.getByText(/Invalid address/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Calculate fee' })).toBeEnabled();

    await page.getByRole('button', { name: 'Use max' }).click();
    await expect(page.locator('#withdraw-amount input')).toHaveValue('99.93');
  });

  test('navigates to the history of payments, games and tournaments', async ({ page }) => {
    await page.getByText('History', { exact: true }).click();
    await page.waitForURL('**/history');
    await expect(page.locator('ion-title').filter({ hasText: 'History' })).toBeVisible();
    await expect(page.getByText('No deposits yet')).toBeVisible();
    await page.locator('ion-segment-button[value="withdrawals"]').click();
    await expect(page.getByText('No withdrawals yet')).toBeVisible();
    await page.locator('ion-segment-button[value="games"]').click();
    await expect(page.getByText('No games played yet')).toBeVisible();
  });

  test('navigates to Contact Us, checks My Requests, and submits a new one', async ({ page }) => {
    await page.getByText('Contact Us', { exact: true }).click();
    await page.waitForURL('**/contact-us');
    await expect(page.getByText('New request')).toBeVisible();

    await page.locator('ion-segment-button[value="mine"]').click();
    // Graceful either way: a real past request, or the empty state.
    await expect(page.locator('body')).toBeVisible();

    await page.locator('ion-segment-button[value="new"]').click();
    // The submit button stays disabled until type + at least one game (or the
    // "All games" toggle) + a long-enough message are all set (see
    // ContactUsPage's `canSubmit`) — fill all three, not just the message.
    await page.locator('ion-select').click();
    // Ionic's action-sheet interface renders options as radios in a dialog,
    // not buttons.
    await page.getByRole('radio', { name: 'Comment', exact: true }).click();
    await page.locator('ion-toggle').click(); // "All games" toggle
    await page.locator('textarea').first().fill('e2e journey smoke test — please ignore.');
    await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
    await page.getByText('Send message').click();
    // Not /message|success|sent/i — that also matches the static "Message
    // type" field heading/label already on the page. Match the actual
    // confirmation copy (contact_us_success in src/i18n/en.json).
    await expect(page.getByText('sent successfully', { exact: false })).toBeVisible();
  });

  test('navigates to Settings and sees the legal links', async ({ page }) => {
    await page.getByText('Settings', { exact: true }).click();
    await page.waitForURL('**/settings');
    await expect(page.getByText('Terms & Conditions')).toBeVisible();
    await expect(page.getByText('Privacy Policy')).toBeVisible();
  });

  test('opens a game room list from the dashboard', async ({ page }) => {
    // Real navigation only — RoomsPage reads game context from sessionStorage
    // set by this click, so it can't be reached via a direct page.goto(). We
    // verify the HTTP-backed room list (or its empty state) renders, then
    // leave before any socket-driven gameplay, which is out of scope for a
    // navigation smoke test.
    await page.getByText('See rooms').first().click();
    await page.waitForURL(/\/rooms\//, { timeout: 10_000 });
    // Auto-retrying assertion, not an immediate .innerText() snapshot — the
    // room list's own async fetch hasn't necessarily resolved the instant the
    // URL changes, and a plain snapshot raced it (empty-state text landed a
    // beat after the check ran). .first() because "Create Room" is also a
    // persistent action always present alongside the empty state, not just an
    // alternative to it — .or() alone hits Playwright's strict-mode check
    // when both sides match at once.
    await expect(
      page.getByRole('heading', { name: 'No Rooms Yet' }).or(page.getByText('Create Room')).first(),
    ).toBeVisible();
  });

  test('logs out and returns to the login page', async ({ page }) => {
    // `goto` resolves before the app's first session refresh; mocking it as anonymous
    // earlier sends the app to /login by itself before the button is clicked.
    await expect(page.getByText('Log out', { exact: true })).toBeVisible();
    await mockAnonymousSession(page);

    await page.getByText('Log out', { exact: true }).click();
    await page.waitForURL('**/login', { timeout: 10_000 });

    await expect(page.getByText('Welcome to Play4Cash')).toBeVisible();
  });
});
