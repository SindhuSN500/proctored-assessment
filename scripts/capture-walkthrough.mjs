// Regenerates docs/screenshots for docs/WALKTHROUGH.md.
// Usage: npm run build && npm run walkthrough   (set PW_CHROME_PATH to use an installed Chrome)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';

const OUT = 'docs/screenshots';
const KEY = 'walkthrough-key';
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync('data', { recursive: true });

function boot(port, db, extra = {}) {
  for (const f of [db, `${db}-wal`, `${db}-shm`]) fs.rmSync(f, { force: true });
  const p = spawn('node', ['server/index.js'], { env: { ...process.env, NODE_ENV: 'production', PORT: String(port), DB_FILE: db, REVIEWER_KEY: KEY, ...extra }, stdio: 'ignore' });
  return new Promise((r) => setTimeout(() => r(p), 900));
}

const main = await boot(4300, 'data/walkthrough.db');
const short = await boot(4301, 'data/walkthrough-short.db', { ASSESSMENT_DURATION_MS: '6000' });
const browser = await chromium.launch(process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
const shot = (page, name, full = false) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });

async function candidate(page, base, name, email, act) {
  await page.goto(base);
  await page.fill('input[name=name]', name);
  await page.fill('input[name=email]', email);
  await page.check('input[name=webcam]');
  await page.check('input[name=screen]');
  await page.click('button:has-text("Start assessment")');
  await page.getByTestId('timer').waitFor();
  await act?.(page);
}
const blurFocusOnly = (page) => page.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
const blurFocus = async (page) => { await blurFocusOnly(page); await page.getByTestId('away-ok').click(); };
const paste = (page, n) => page.getByTestId('code-editor').evaluate((el, len) => {
  const dt = new DataTransfer(); dt.setData('text/plain', 'x'.repeat(len));
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
}, n);

const page = await ctx.newPage();
const B = 'http://localhost:4300';

// 1. Onboarding validation
await page.goto(B);
await page.click('button:has-text("Start assessment")');
await shot(page, '01-onboarding-validation');

// 2. Workspace with live telemetry
await candidate(page, B, 'Priya Sharma', 'priya@example.com', async (p) => {
  await p.waitForTimeout(1800);
  for (let i = 0; i < 3; i++) await blurFocus(p);
  await blurFocusOnly(p);
  await shot(p, '02b-return-warning');
  await p.getByTestId('away-ok').click();
  await p.getByTestId('language-select').selectOption('python');
  await paste(p, 240);
  await p.getByTestId('code-editor').fill('import sys\n\n\ndef main():\n    data = sys.stdin.read().split()\n    n = int(data[0])\n    nums = list(map(int, data[1:1 + n]))\n    target = int(data[1 + n])\n\n    seen = {}\n    for i, x in enumerate(nums):\n        if target - x in seen:\n            print(seen[target - x], i)\n            return\n        seen[x] = i\n\n\nif __name__ == "__main__":\n    main()\n');
});
await page.waitForTimeout(31_000); // a second 30-second snapshot for the gallery
await shot(page, '02-workspace');
await page.getByTestId('submit').click();
await page.getByTestId('confirm-submit-yes').click();
await page.getByTestId('done').waitFor();
await shot(page, '03-submitted');

// More candidates for a realistic roster
const p2 = await ctx.newPage();
await candidate(p2, B, 'Rapid Ravi', 'ravi@example.com', async (p) => {
  for (let i = 0; i < 5; i++) await blurFocus(p);
  await p.getByTestId('language-select').selectOption('javascript');
  await p.getByTestId('code-editor').fill('function twoSum(nums, target) {\n  for (let i = 0; i < nums.length; i++)\n    for (let j = i + 1; j < nums.length; j++)\n      if (nums[i] + nums[j] === target) return [i, j];\n}\n');
  await p.getByTestId('submit').click();
  await p.getByTestId('confirm-submit-yes').click();
  await p.getByTestId('done').waitFor();
});
const p3 = await (await browser.newContext()).newPage();
await candidate(p3, B, 'Still Working Sam', 'sam@example.com');

// 4. Offline at 00:00 (short server)
const p4 = await (await browser.newContext({ viewport: { width: 1280, height: 820 } })).newPage();
await candidate(p4, 'http://localhost:4301', 'Offline Omar', 'omar@example.com', async (p) => {
  await p.getByTestId('language-select').selectOption('cpp');
  await p.getByTestId('code-editor').fill('#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // almost done\n    return 0;\n}\n');
  await p.context().setOffline(true);
  await p.getByTestId('retry-alert').waitFor({ timeout: 15000 });
});
await shot(p4, '04-offline-retry-alert');

// 5. Reviewer roster + audit
await page.goto(`${B}/reviewer`);
await page.fill('input[name=reviewerKey]', KEY);
await page.click('button:has-text("Continue")');
await page.getByTestId('roster').waitFor();
await shot(page, '05-reviewer-roster');
await page.getByRole('link', { name: 'Priya Sharma', exact: true }).click();
await page.getByTestId('session-audit').waitFor();
await shot(page, '06-session-audit', true);

// 6. Camera evidence: Chrome's fake camera shows a test pattern with no face, so
// the camera check confirms "no face" and takes an evidence snapshot.
const camBrowser = await chromium.launch({
  ...(process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {}),
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const camCtx = await camBrowser.newContext({ viewport: { width: 1280, height: 820 }, permissions: ['camera'] });
const cam = await camCtx.newPage();
await candidate(cam, B, 'Camera Kiran', 'kiran@example.com', async (p) => {
  await p.getByTestId('camera-status').filter({ hasText: 'No face detected' }).waitFor({ timeout: 30_000 });
  await p.waitForTimeout(1500);
  await p.getByTestId('code-editor').fill('// answer');
  await p.getByTestId('submit').click();
  await p.getByTestId('confirm-submit-yes').click();
  await p.getByTestId('done').waitFor();
});
await page.goto(`${B}/reviewer`);
await page.getByRole('link', { name: 'Camera Kiran', exact: true }).click();
await page.getByTestId('session-audit').waitFor();
await page.locator('#snapshots').scrollIntoViewIfNeeded();
await page.getByTestId('gallery-evidence-only').check();
await page.getByTestId('gallery-item').first().getByRole('button').click();
await page.getByTestId('snapshot-viewer').waitFor();
await page.waitForTimeout(300);
await shot(page, '08-snapshot-viewer');
await page.keyboard.press('Escape');
await camBrowser.close();

// 6. Corrupt telemetry fallback (UC-06): inject bad rows directly
const db = new DatabaseSync('data/walkthrough.db');
const id = db.prepare("SELECT id FROM sessions WHERE candidate_email = 'ravi@example.com'").get().id;
const ins = db.prepare('INSERT INTO events (session_id, client_event_id, type, client_ts, server_ts, data) VALUES (?, ?, ?, ?, ?, ?)');
const t = Date.now();
ins.run(id, 'evt-corrupt-demo-1', 'clipboard_paste', t, t, '{truncated');
ins.run(id, 'evt-corrupt-demo-2', 'mystery_event', t + 1, t + 1, '{}');
db.close();
await page.goto(`${B}/reviewer/sessions/${id}`);
await page.getByTestId('session-audit').waitFor();
await shot(page, '07-corrupt-telemetry-fallback', true);

await browser.close();
main.kill();
short.kill();
console.log(`Screenshots written to ${OUT}/`);
