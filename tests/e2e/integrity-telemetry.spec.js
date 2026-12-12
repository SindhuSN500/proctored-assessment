import { test, expect } from '@playwright/test';
import { startAssessment, switchAway, pasteIntoEditor, submitSolution, openReviewer, apiGet } from './helpers.js';

/**
 * The verification scenario from the bug report, end to end, against the real
 * server and database: 4 tab switches, a 150-character paste, a 65-second wait
 * for two 30-second snapshots, submit, then the reviewer page.
 */
test('integrity scenario: 4 switches + large paste + 65 s of snapshots reach the reviewer', async ({ page }) => {
  test.setTimeout(150_000);
  await startAssessment(page, { name: 'Integrity Ivy', email: 'ivy@example.com' });
  const startedAt = Date.now();

  for (let i = 1; i <= 4; i++) {
    await switchAway(page, { awayMs: 300, dismiss: false });
    await expect(page.getByTestId('away-warning')).toBeVisible();
    await expect(page.getByTestId('away-count')).toHaveText(String(i));
    await page.getByTestId('away-ok').click();
    await expect(page.getByTestId('away-warning')).toBeHidden();
  }
  await pasteIntoEditor(page, 'x'.repeat(150));
  await expect(page.getByTestId('counters')).toContainText('Tab switches: 4');
  await expect(page.getByTestId('counters')).toContainText('Pastes: 1');

  // One snapshot at start, then one every 30 s: after 65 s there are at least 3.
  const waitMs = 65_000 - (Date.now() - startedAt);
  if (waitMs > 0) await page.waitForTimeout(waitMs);
  await expect(page.getByTestId('counters')).toContainText(/Snapshots: ([3-9]|\d\d)/);

  await submitSolution(page);
  await expect(page.getByTestId('done')).toBeVisible();

  // Reviewer roster: name links to the audit page.
  await openReviewer(page);
  const row = page.getByRole('row', { name: /Integrity Ivy/ });
  await expect(row).toContainText('Submitted');
  await expect(row.getByTestId('roster-switches')).toHaveText('4');
  await expect(row.getByTestId('roster-pastes')).toHaveText('1');
  expect(Number(await row.getByTestId('roster-snapshots').textContent())).toBeGreaterThanOrEqual(3);
  await row.getByRole('link', { name: 'Integrity Ivy', exact: true }).click();
  await expect(page).toHaveURL(/\/reviewer\/sessions\/[\w-]+$/);

  await expect(page.getByTestId('stat-tab-switches')).toContainText('4');
  await expect(page.getByTestId('stat-pastes')).toContainText('1 (1 over 100 chars)');
  await expect(page.getByTestId('flag-list').locator('[data-flag="excessive_tab_switches"]')).toBeVisible();
  await expect(page.getByTestId('flag-list').locator('[data-flag="large_paste"]')).toBeVisible();
  expect(Number(await page.getByTestId('stat-flagged').textContent())).toBeGreaterThanOrEqual(2);

  const shots = page.getByTestId('gallery-item');
  expect(await shots.count()).toBeGreaterThanOrEqual(3);
  await expect(shots.first()).toContainText('Mock capture'); // no webcam in this browser

  // Snapshots open full size; arrows move between them; Download is offered.
  await shots.first().getByRole('button').click();
  const viewer = page.getByTestId('snapshot-viewer');
  await expect(viewer).toContainText('Snapshot 1 of');
  await expect(page.getByTestId('viewer-download')).toHaveAttribute('download', /^snapshot-[0-9a-f]{8}-01\.jpg$/);
  await page.keyboard.press('ArrowRight');
  await expect(viewer).toContainText('Snapshot 2 of');
  await page.getByTestId('viewer-close').click();
  await expect(viewer).toBeHidden();
  // Thumbnails in the timeline open the same viewer.
  await page.locator('.tl-thumb-btn').first().click();
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('timeline')).toContainText('Left the window');
});

test('leaving through a link while the test is open is recorded as leaving', async ({ page, request, baseURL }) => {
  await startAssessment(page, { name: 'Link Leo', email: 'leo@example.com' });
  await expect(page.getByRole('link', { name: 'Reviewer' })).toHaveCount(0); // no way out in the header during a test
  await page.goto('/reviewer'); // the candidate types another address
  await page.goto('/assessment');
  await expect(page.getByTestId('away-warning')).toBeVisible();
  await page.getByTestId('away-ok').click();
  await submitSolution(page);
  await expect(page.getByTestId('done')).toBeVisible();

  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  const s = sessions.find((x) => x.email === 'leo@example.com');
  const detail = await apiGet(request, baseURL, `/api/reviewer/sessions/${s.id}`);
  const switches = detail.events.filter((e) => e.type.startsWith('integrity_')).map((e) => e.type);
  expect(switches).toEqual(['integrity_blur', 'integrity_focus']);
});
