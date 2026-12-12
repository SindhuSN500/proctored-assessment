import { expect, test } from '@playwright/test';
import { apiGet, openReviewer, pasteIntoEditor, startAssessment, submitSolution, switchAway } from './helpers.js';

const SOLUTION = `function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const j = seen.get(target - nums[i]);
    if (j !== undefined) return [j, i];
    seen.set(nums[i], i);
  }
}`;

test('UC-01: empty onboarding is blocked and no session starts', async ({ page, request, baseURL }) => {
  const before = (await apiGet(request, baseURL, '/api/reviewer/sessions')).sessions.length;
  await page.goto('/');
  await page.click('button:has-text("Start assessment")');
  await expect(page.getByText('Please enter your name.')).toBeVisible();
  await expect(page.getByText('Please enter your email.')).toBeVisible();
  await expect(page.getByText('Both consents are required to start.')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  expect(sessions).toHaveLength(before); // other spec files may have run first
});

test('happy path: start → focus switch → paste → submit → reviewer audit', async ({ page }) => {
  await startAssessment(page, { name: 'Priya Sharma', email: 'priya@example.com' });
  await expect(page.getByTestId('timer')).toHaveText(/^1[45]:\d\d$/);

  await page.getByTestId('language-select').selectOption('javascript');
  await switchAway(page);
  await pasteIntoEditor(page, 'x'.repeat(150));
  await page.getByTestId('code-editor').fill(SOLUTION);
  await expect(page.getByTestId('counters')).toContainText('Tab switches: 1');
  await expect(page.getByTestId('counters')).toContainText('Pastes: 1');
  await expect(page.getByTestId('counters')).toContainText('Snapshots: 1', { timeout: 5000 });

  // UC-05 (client side): a double click sends one submission.
  await page.getByTestId('submit').dblclick();
  await expect(page.getByTestId('confirm-submit')).toHaveCount(1); // one dialog, not two
  await page.getByTestId('confirm-submit-yes').click();
  await expect(page.getByTestId('done')).toBeVisible();

  await openReviewer(page);
  const row = page.getByRole('row', { name: /Priya Sharma/ });
  await expect(row).toContainText('Submitted');
  await expect(row).toContainText('Large paste');
  await row.getByRole('link', { name: 'Priya Sharma', exact: true }).click();

  await expect(page).toHaveURL(/\/reviewer\/sessions\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('submitted-code')).toContainText('seen.set(nums[i], i)');
  await expect(page.getByTestId('code-language')).toHaveText('JavaScript');
  await expect(page.getByTestId('stat-tab-switches')).toHaveText('1');
  await expect(page.getByTestId('timeline-integrity_blur')).toHaveCount(1);
  await expect(page.getByTestId('timeline-integrity_focus')).toHaveCount(1);
  await expect(page.getByTestId('timeline-clipboard_paste')).toContainText('150 chars');
  await expect(page.getByTestId('timeline-snapshot_capture').first()).toBeVisible();
  await expect(page.getByTestId('flags')).toContainText('1 paste(s) over 100 chars');
});

test('UC-02: rapid switching produces clean pairs and trips the >3 flag', async ({ page, request, baseURL }) => {
  await startAssessment(page, { name: 'Rapid Ravi', email: 'ravi@example.com' });
  for (let i = 0; i < 6; i++) {
    // blur + visibilitychange fire together in real browsers; the tracker must count one switch.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });
  }
  await expect(page.getByTestId('counters')).toContainText('Tab switches: 6');
  await expect(page.getByTestId('away-count')).toHaveText('6');
  await page.getByTestId('away-ok').click();
  await submitSolution(page);
  await expect(page.getByTestId('done')).toBeVisible();

  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  const s = sessions.find((x) => x.email === 'ravi@example.com');
  const detail = await apiGet(request, baseURL, `/api/reviewer/sessions/${s.id}`);
  const switches = detail.events.filter((e) => e.type.startsWith('integrity_'));
  expect(switches.map((e) => e.type)).toEqual(Array.from({ length: 12 }, (_, i) => (i % 2 ? 'integrity_focus' : 'integrity_blur')));
  for (let i = 1; i < switches.length; i++) expect(switches[i].clientTs).toBeGreaterThan(switches[i - 1].clientTs);
  expect(s.flags).toContainEqual({ code: 'excessive_tab_switches', severity: 'high' });
});

test('refresh mid-test keeps the server deadline and the draft, and counts as leaving the page', async ({ page, request, baseURL }) => {
  await startAssessment(page, { name: 'Refresh Rita', email: 'rita@example.com' });
  await page.getByTestId('code-editor').fill('// work in progress');
  await page.waitForTimeout(2500);
  const before = await page.getByTestId('timer').textContent();
  await page.reload();
  await expect(page.getByTestId('code-editor')).toHaveValue('// work in progress');
  const after = await page.getByTestId('timer').textContent();
  expect(after <= before).toBe(true); // "14:57" <= "14:58": no fresh 15:00
  expect(after).not.toBe('15:00');
  // Root-cause regression: leaving the page used to record only session_resumed, never a switch.
  await expect(page.getByTestId('away-warning')).toBeVisible();
  await expect(page.getByTestId('counters')).toContainText('Tab switches: 1');
  await page.getByTestId('away-ok').click();

  await submitSolution(page);
  await expect(page.getByTestId('done')).toBeVisible();
  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  const detail = await apiGet(request, baseURL, `/api/reviewer/sessions/${sessions.find((x) => x.email === 'rita@example.com').id}`);
  expect(detail.events.some((e) => e.type === 'session_resumed')).toBe(true);
  const nav = detail.events.filter((e) => e.type.startsWith('integrity_'));
  expect(nav.map((e) => [e.type, e.data.reason])).toEqual([
    ['integrity_blur', 'navigation'],
    ['integrity_focus', 'navigation'],
  ]);
  expect(detail.stats.tabSwitches).toBe(1);
});

test('reviewer roster polls on an interval instead of re-fetching every render (BUG-02)', async ({ page }) => {
  let calls = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/api/reviewer/sessions')) calls += 1;
  });
  await openReviewer(page);
  await expect(page.getByTestId('roster')).toBeVisible();
  await page.waitForTimeout(3000);
  expect(calls).toBeLessThanOrEqual(2); // initial load (+ at most one if the key form re-mounts)
});
