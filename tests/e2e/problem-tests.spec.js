import { expect, test } from '@playwright/test';
import { apiGet, openReviewer, startAssessment, submitSolution } from './helpers.js';

test('candidates see only sample test cases; reviewers see sample and hidden cases', async ({ page, request, baseURL }) => {
  await startAssessment(page, { name: 'Sample Suresh', email: 'suresh@example.com' });

  const question = page.locator('.question');
  await expect(question).toContainText('Sample 0');
  await expect(question).toContainText('Sample 1');
  await expect(question).not.toContainText('Sample 2');
  const pageText = await page.locator('body').innerText();
  expect(pageText).not.toContain('1000000000 1 2 3 -1000000000'); // a hidden case's input
  // Candidates may be told hidden tests exist, but must never see their data or labels.
  expect(pageText).not.toMatch(/-1 -2 -3 -5|0 4 3 0|2 5 5 11 30/);
  expect(await page.locator('[data-testid^="problem-test-"]').count()).toBe(0);

  await page.getByTestId('code-editor').fill('// answer');
  await submitSolution(page);
  await expect(page.getByTestId('done')).toBeVisible();

  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  const s = sessions.find((x) => x.email === 'suresh@example.com');
  await openReviewer(page, `/reviewer/sessions/${s.id}`);
  const table = page.getByTestId('problem-testcases');
  await expect(table.getByTestId('problem-test-sample')).toHaveCount(2);
  await expect(table.getByTestId('problem-test-hidden')).toHaveCount(5);
  await expect(table).toContainText('1000000000 1 2 3 -1000000000');
  await expect(table).toContainText('does not run code');
});
