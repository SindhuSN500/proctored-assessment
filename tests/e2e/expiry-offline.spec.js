import { expect, test } from '@playwright/test';
import { apiGet, startAssessment } from './helpers.js';

// This server runs with an 8-second assessment clock (see playwright.config.js).
test.use({ baseURL: 'http://localhost:4174' });

test('UC-04: network drop at 00:00 caches locally, alerts, and retries on reconnect', async ({ page, context, request, baseURL }) => {
  await startAssessment(page, { name: 'Offline Omar', email: 'omar@example.com' });
  await page.getByTestId('language-select').selectOption('cpp');
  await page.getByTestId('code-editor').fill('int main() { return 0; } // return [0, 1]');
  await page.getByTestId('add-testcase').click();
  await page.getByLabel('Test case 1 input').fill('3\n3 2 4\n6');
  await page.getByLabel('Test case 1 expected output').fill('1 2');

  await context.setOffline(true);
  await expect(page.getByTestId('timer')).toHaveText('00:00', { timeout: 12_000 });
  await expect(page.getByTestId('code-editor')).toBeDisabled(); // locks immediately
  await expect(page.getByTestId('language-select')).toBeDisabled();
  await expect(page.getByTestId('add-testcase')).toBeDisabled();
  await expect(page.getByLabel('Test case 1 input')).toBeDisabled();
  await expect(page.getByTestId('retry-alert')).toBeVisible({ timeout: 8000 });

  const cached = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pa.pendingSubmission.')));
  expect(cached).toHaveLength(1); // local fallback cache

  await context.setOffline(false);
  await expect(page.getByTestId('done')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('done')).toContainText('submitted automatically');

  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  const s = sessions.find((x) => x.email === 'omar@example.com');
  expect(s.status).toBe('submitted');
  const detail = await apiGet(request, baseURL, `/api/reviewer/sessions/${s.id}`);
  expect(detail.submissionReason).toBe('auto');
  expect(detail.language).toBe('cpp'); // auto-submit keeps the selected language
  expect(detail.testCases).toEqual([{ input: '3\n3 2 4\n6', expectedOutput: '1 2' }]); // and the test cases
  expect(['on_time', 'within_grace']).toContain(detail.submissionTiming);
  expect(detail.code).toContain('return [0, 1]');
});
