import { expect, test } from '@playwright/test';
import { apiGet, openReviewer, startAssessment } from './helpers.js';

const editor = (page) => page.getByTestId('code-editor');
const select = (page) => page.getByTestId('language-select');

test('defaults to Java, preserves code per language, and switching never resets the timer or counts as a paste', async ({ page, request, baseURL }) => {
  await startAssessment(page, { name: 'Lang Lakshmi', email: 'lakshmi@example.com' });

  await expect(select(page)).toHaveValue('java');
  await expect(editor(page)).toHaveValue(/public class Main/);
  await expect(page.getByTestId('editor-highlight').locator('.hljs-keyword').first()).toBeVisible();
  for (const id of ['java', 'python', 'c', 'cpp', 'javascript', 'csharp']) {
    await expect(select(page).locator(`option[value="${id}"]`)).toHaveCount(1);
  }

  await editor(page).fill('// my Java attempt');
  await page.waitForTimeout(1200);
  const before = await page.getByTestId('timer').textContent();

  await select(page).selectOption('python');
  await expect(editor(page)).toHaveValue(/def main\(\):/); // Python starter code
  await expect(page.locator('.editor')).toHaveAttribute('data-language', 'python');
  await editor(page).fill('print("python attempt")');

  await select(page).selectOption('csharp');
  await expect(editor(page)).toHaveValue(/public static void Main\(\)/);

  await select(page).selectOption('java');
  await expect(editor(page)).toHaveValue('// my Java attempt');
  await select(page).selectOption('python');
  await expect(editor(page)).toHaveValue('print("python attempt")');

  // Programmatic starter code is not a clipboard event.
  await expect(page.getByTestId('counters')).toContainText('Pastes: 0');
  // Same session, same server deadline: the countdown kept running.
  const after = await page.getByTestId('timer').textContent();
  expect(after <= before).toBe(true);
  expect(after).not.toBe('15:00');

  await page.getByTestId('submit').click();
  await expect(page.getByTestId('done')).toBeVisible();

  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  const mine = sessions.filter((s) => s.email === 'lakshmi@example.com');
  expect(mine).toHaveLength(1); // switching languages never created a new session
  const detail = await apiGet(request, baseURL, `/api/reviewer/sessions/${mine[0].id}`);
  expect(detail).toMatchObject({ language: 'python', code: 'print("python attempt")' });
  expect(detail.stats.languageSwitches).toBe(4);
  expect(detail.stats.pastes).toBe(0);
  expect(detail.flags).toEqual([]);

  await openReviewer(page, `/reviewer/sessions/${mine[0].id}`);
  await expect(page.getByTestId('code-language')).toHaveText('Python');
  await expect(page.getByTestId('stat-language')).toContainText('Python');
  await expect(page.getByTestId('submitted-code').locator('.hljs-built_in, .hljs-string').first()).toBeVisible();
  await expect(page.getByText('Switched language: Java → Python')).toHaveCount(2); // switched that way twice
  await expect(page.getByText('Switched language: Python → C#')).toHaveCount(1);

  await page.goto('/reviewer');
  await expect(page.getByRole('row', { name: /Lang Lakshmi/ }).getByTestId('roster-language')).toHaveText('Python');
});

test('a refresh keeps the selected language and every draft', async ({ page }) => {
  await startAssessment(page, { name: 'Reload Rahul', email: 'rahul@example.com' });
  await editor(page).fill('// java draft');
  await select(page).selectOption('c');
  await editor(page).fill('/* c draft */');

  await page.reload();
  await expect(select(page)).toHaveValue('c');
  await expect(editor(page)).toHaveValue('/* c draft */');
  await select(page).selectOption('java');
  await expect(editor(page)).toHaveValue('// java draft');
});

test('editor auto-indents with the language indent and keeps fast typing in order', async ({ page }) => {
  await startAssessment(page, { name: 'Indent Ira', email: 'ira@example.com' });
  await select(page).selectOption('python');
  await editor(page).fill('');
  await editor(page).click();
  await page.keyboard.type('def f(x):');
  await page.keyboard.press('Enter');
  await page.keyboard.type('return x'); // typed immediately after Enter (BUG-08)
  await expect(editor(page)).toHaveValue('def f(x):\n    return x');
});

test('candidate adds test cases before submitting; they survive a language switch and reach the reviewer', async ({ page, request, baseURL }) => {
  await startAssessment(page, { name: 'Tester Tara', email: 'tara@example.com' });
  await expect(page.getByTestId('no-testcases')).toBeVisible();

  await page.getByTestId('add-testcase').click();
  await page.getByLabel('Test case 1 input').fill('4\n2 7 11 15\n9');
  await page.getByLabel('Test case 1 expected output').fill('0 1');
  await page.getByTestId('add-testcase').click();
  await page.getByLabel('Test case 2 input').fill('2\n-3 3\n0');
  await page.getByLabel('Test case 2 expected output').fill('0 1');
  await page.getByTestId('add-testcase').click(); // a third row left blank is not submitted

  await select(page).selectOption('python');
  await expect(page.getByTestId('testcase')).toHaveCount(3);
  await page.reload();
  await expect(page.getByLabel('Test case 2 input')).toHaveValue('2\n-3 3\n0');
  await expect(page.getByTestId('counters')).toContainText('Pastes: 0'); // not editor activity

  await page.getByTestId('submit').click();
  await expect(page.getByTestId('done')).toBeVisible();

  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  const s = sessions.find((x) => x.email === 'tara@example.com');
  expect(s.testCaseCount).toBe(2);

  await openReviewer(page, `/reviewer/sessions/${s.id}`);
  await expect(page.getByTestId('reviewer-testcase')).toHaveCount(2);
  await expect(page.getByTestId('reviewer-testcases')).toContainText('2 7 11 15');
});
