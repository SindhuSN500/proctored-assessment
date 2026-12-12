import { expect } from '@playwright/test';

export const REVIEWER_KEY = 'e2e-key';

export async function startAssessment(page, { name, email }) {
  await page.goto('/');
  await page.fill('input[name=name]', name);
  await page.fill('input[name=email]', email);
  await page.check('input[name=webcam]');
  await page.check('input[name=screen]');
  await page.click('button:has-text("Start assessment")');
  await expect(page.getByTestId('timer')).toBeVisible();
}

/** What the browser fires when the candidate switches tabs or windows. */
export async function switchAway(page, { awayMs = 50, dismiss = true } = {}) {
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(awayMs);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  // Coming back shows the "You left the assessment" warning; acknowledge it like a candidate would.
  if (dismiss) await page.getByTestId('away-ok').click();
}

/** A real ClipboardEvent with a DataTransfer payload, as produced by Ctrl+V. */
export async function pasteIntoEditor(page, text) {
  await page.getByTestId('code-editor').evaluate((el, value) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', value);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}

export async function openReviewer(page, path = '/reviewer') {
  await page.goto(path);
  const keyInput = page.locator('input[name=reviewerKey]');
  if (await keyInput.isVisible().catch(() => false)) {
    await keyInput.fill(REVIEWER_KEY);
    await page.click('button:has-text("Continue")');
  }
}

export const apiGet = (request, baseURL, path) =>
  request.get(`${baseURL}${path}`, { headers: { 'x-reviewer-key': REVIEWER_KEY } }).then((r) => r.json());

/** Manual submit: click Submit, then confirm in the dialog. */
export async function submitSolution(page) {
  await page.getByTestId('submit').click();
  await page.getByTestId('confirm-submit-yes').click();
}
