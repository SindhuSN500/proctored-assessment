import { expect, test } from '@playwright/test';
import { apiGet, startAssessment } from './helpers.js';

const editor = (page) => page.getByTestId('code-editor');

test('submit asks for confirmation; Cancel and Escape keep the candidate working', async ({ page, request, baseURL }) => {
  await startAssessment(page, { name: 'Confirm Chitra', email: 'chitra@example.com' });
  await editor(page).fill('// draft');

  // Regression (BUG-17): a style for another page turned the button white on white.
  const look = await page.getByTestId('submit').evaluate((b) => {
    const st = getComputedStyle(b);
    return { bg: st.backgroundColor, color: st.color };
  });
  expect(look.bg).not.toBe('rgba(0, 0, 0, 0)');
  expect(look.bg).not.toBe(look.color);
  await expect(page.getByTestId('submit')).toBeInViewport();

  await page.getByTestId('submit').click();
  await expect(page.getByTestId('confirm-submit')).toContainText('Java');
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('confirm-submit')).toHaveCount(0);
  await expect(editor(page)).toBeEditable();

  await page.getByTestId('submit').click();
  await page.mouse.click(10, 10); // a click outside the dialog does not close it (BUG-13)
  await expect(page.getByTestId('confirm-submit')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('confirm-submit')).toHaveCount(0);

  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  expect(sessions.find((s) => s.email === 'chitra@example.com').status).toBe('in_progress'); // nothing was submitted
});

test('reset code needs a second click and only resets the current language', async ({ page }) => {
  await startAssessment(page, { name: 'Reset Ravi', email: 'reset@example.com' });
  await editor(page).fill('// java work');
  await page.getByTestId('language-select').selectOption('python');
  await editor(page).fill('# python work');

  await page.getByTestId('reset-code').click();
  await expect(page.getByTestId('reset-code')).toHaveText('Click again to reset');
  await expect(editor(page)).toHaveValue('# python work'); // first click does nothing yet
  await page.getByTestId('reset-code').click();
  await expect(editor(page)).toHaveValue(/def main\(\):/); // Python starter code is back

  await page.getByTestId('language-select').selectOption('java');
  await expect(editor(page)).toHaveValue('// java work'); // other language untouched
  await expect(page.getByTestId('counters')).toContainText('Pastes: 0');
});

test('test case console shows each sample, and the draft is reported as saved', async ({ page }) => {
  await startAssessment(page, { name: 'Console Kavya', email: 'kavya@example.com' });
  const consoleBox = page.getByTestId('sample-console');
  await expect(consoleBox).toContainText('Code is not run here');
  await expect(page.getByTestId('sample-input')).toHaveText('4\n2 7 11 15\n9');
  await expect(page.getByTestId('sample-output')).toHaveText('0 1');
  await page.getByTestId('sample-tab-1').click();
  await expect(page.getByTestId('sample-input')).toHaveText('3\n3 2 4\n6');
  await expect(page.getByTestId('sample-output')).toHaveText('1 2');
  await expect(consoleBox).not.toContainText('1000000000'); // hidden cases never appear

  await editor(page).fill('// typing');
  await expect(page.getByTestId('save-status')).toHaveText('Draft saved on this device');
});
