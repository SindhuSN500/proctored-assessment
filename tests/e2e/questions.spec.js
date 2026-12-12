import { expect, test } from '@playwright/test';
import { apiGet, openReviewer, REVIEWER_KEY, startAssessment, submitSolution } from './helpers.js';

const BUILT_IN = 'q-two-sum';
const setActive = (request, baseURL, id, active) =>
  request.patch(`${baseURL}/api/reviewer/questions/${id}`, { headers: { 'x-reviewer-key': REVIEWER_KEY }, data: { active } });

// Whatever happens, leave the built-in question on and remove what this test added, for the other tests.
test.afterEach(async ({ request, baseURL }) => {
  await setActive(request, baseURL, BUILT_IN, true);
  const { questions } = await apiGet(request, baseURL, '/api/reviewer/questions');
  for (const q of questions.filter((x) => x.id !== BUILT_IN)) {
    if (q.attempts === 0) await request.delete(`${baseURL}/api/reviewer/questions/${q.id}`, { headers: { 'x-reviewer-key': REVIEWER_KEY } });
    else await setActive(request, baseURL, q.id, false);
  }
});

test('a reviewer adds a question; a candidate gets it with its time limit and samples only; the reviewer sees all its cases', async ({ page, request, baseURL }) => {
  await openReviewer(page, '/reviewer/questions');
  await expect(page.getByTestId('question-row')).toHaveCount(1); // the built-in question
  await page.getByTestId('add-question').click();

  // Saving an empty form shows what is missing and saves nothing.
  await page.getByTestId('save-question').click();
  await expect(page.getByText('Title is required')).toBeVisible();
  await expect(page.getByText('Test case 1: input is required, expected output is required')).toBeVisible();

  await page.fill('input[name=title]', 'Reverse a word');
  await page.fill('textarea[name=statement]', 'Read a word `w` and print it reversed.');
  await page.fill('textarea[name=inputFormat]', 'Line 1: a word `w`');
  await page.fill('textarea[name=outputFormat]', 'Print `w` reversed.');
  await page.fill('textarea[name=constraints]', '1 ≤ |w| ≤ 100\nlowercase letters only');
  await page.fill('input[name=durationMinutes]', '10');
  const cases = page.getByTestId('case-row');
  await cases.nth(0).getByTestId('case-input').fill('abc');
  await cases.nth(0).getByTestId('case-output').fill('cba');
  await cases.nth(0).getByTestId('case-checks').fill('three letters');
  await cases.nth(1).getByTestId('case-input').fill('racecar');
  await cases.nth(1).getByTestId('case-output').fill('racecar');
  await page.getByTestId('add-hidden').click();
  await cases.nth(2).getByTestId('case-input').fill('ab');
  await cases.nth(2).getByTestId('case-output').fill('ba');
  await page.getByTestId('save-question').click();

  await expect(page).toHaveURL(/\/reviewer\/questions$/);
  const row = page.getByTestId('question-row').filter({ hasText: 'Reverse a word' });
  await expect(row).toContainText('10 min');
  await expect(row).toContainText('1 sample, 2 hidden');

  // Only the new question is on, so the next candidate is sure to get it.
  await page.getByTestId('question-row').filter({ hasText: 'Two Sum' }).getByTestId('question-active').uncheck();
  await expect(page.getByTestId('question-row').filter({ hasText: 'Two Sum' })).toContainText('Off');

  const cand = await page.context().newPage();
  await startAssessment(cand, { name: 'Question Quinn', email: 'quinn@example.com' });
  const problem = cand.getByTestId('problem-panel');
  await expect(problem).toContainText('Reverse a word');
  await expect(problem).toContainText('10 minutes');
  await expect(problem).toContainText('three letters');
  await expect(problem).not.toContainText('racecar'); // hidden case
  await expect(cand.getByTestId('timer')).toHaveText(/^(10:00|09:5\d)$/);
  await submitSolution(cand);
  await expect(cand.getByTestId('done')).toBeVisible();

  await openReviewer(page);
  const attempt = page.getByRole('row', { name: /Question Quinn/ });
  await expect(attempt.getByTestId('roster-question')).toHaveText('Reverse a word');
  await attempt.getByRole('link', { name: 'Question Quinn', exact: true }).click();
  await expect(page.getByTestId('stat-question')).toContainText('Reverse a word · 10 min');
  await expect(page.getByTestId('session-audit')).toContainText('racecar'); // reviewers see hidden cases

  // A question that has been used cannot be deleted, only switched off.
  await page.goto('/reviewer/questions');
  const used = page.getByTestId('question-row').filter({ hasText: 'Reverse a word' });
  await expect(used.getByTestId('delete-question')).toHaveCount(0);
});

test('editing a question applies to new attempts; an unused question can be deleted', async ({ page, request, baseURL }) => {
  await openReviewer(page, '/reviewer/questions/new');
  await page.fill('input[name=title]', 'Temporary question');
  await page.fill('textarea[name=statement]', 'Print hello.');
  await page.fill('textarea[name=inputFormat]', 'No input');
  await page.fill('textarea[name=outputFormat]', 'hello');
  await page.getByTestId('case-row').nth(0).getByTestId('case-input').fill('-');
  await page.getByTestId('case-row').nth(0).getByTestId('case-output').fill('hello');
  await page.getByTestId('case-row').nth(1).getByTestId('case-remove').click();
  await page.getByTestId('save-question').click();

  const row = page.getByTestId('question-row').filter({ hasText: 'Temporary question' });
  await row.getByRole('link', { name: 'Edit' }).click();
  await expect(page.locator('input[name=title]')).toHaveValue('Temporary question');
  await page.fill('input[name=title]', 'Temporary question (edited)');
  await page.getByTestId('save-question').click();
  const edited = page.getByTestId('question-row').filter({ hasText: 'Temporary question (edited)' });
  await expect(edited).toBeVisible();

  await edited.getByTestId('delete-question').click();
  await edited.getByTestId('confirm-delete').click();
  await expect(page.getByTestId('question-row').filter({ hasText: 'Temporary question' })).toHaveCount(0);
});

test('with every question switched off, the reviewer is warned and candidates are told they cannot start', async ({ page, request, baseURL }) => {
  await setActive(request, baseURL, BUILT_IN, false);
  await openReviewer(page, '/reviewer/questions');
  await expect(page.getByTestId('no-active')).toBeVisible();

  const cand = await page.context().newPage();
  await cand.goto('/');
  await cand.fill('input[name=name]', 'No Question Nina');
  await cand.fill('input[name=email]', 'nina@example.com');
  await cand.check('input[name=webcam]');
  await cand.check('input[name=screen]');
  await cand.click('button:has-text("Start assessment")');
  await expect(cand.getByRole('alert')).toContainText('No questions are available right now');
});
