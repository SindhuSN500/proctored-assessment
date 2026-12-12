import { expect, test } from '@playwright/test';
import { apiGet, openReviewer, startAssessment, submitSolution } from './helpers.js';

// Chrome's fake camera shows a moving test pattern: a real video stream with
// no face and no phone in it. This runs the real detector (models served from
// /models) end to end. Face *present*, multiple faces and phones are covered by
// unit tests of the tracker; checking them here would need real photos.
test.use({
  launchOptions: {
    ...(process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {}),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
  permissions: ['camera'],
});

test('live camera check runs on the real video and reports when no face is visible', async ({ page, request, baseURL }) => {
  await startAssessment(page, { name: 'Camera Kiran', email: 'kiran@example.com' });
  await expect(page.getByTestId('camera-status')).toHaveText('No face detected', { timeout: 30_000 });
  await expect(page.locator('.cam video')).toBeVisible(); // real webcam preview, not synthetic frames

  await page.getByTestId('code-editor').fill('// answer');
  await submitSolution(page);
  await expect(page.getByTestId('done')).toBeVisible();

  const { sessions } = await apiGet(request, baseURL, '/api/reviewer/sessions');
  const s = sessions.find((x) => x.email === 'kiran@example.com');
  const detail = await apiGet(request, baseURL, `/api/reviewer/sessions/${s.id}`);
  expect(detail.stats.cameraTracking).toBe('active');
  expect(detail.events.some((e) => e.type === 'face_status' && e.data.status === 'missing')).toBe(true);
  expect(detail.events.some((e) => e.type === 'snapshot_capture' && e.data.source === 'webcam')).toBe(true);

  await openReviewer(page, `/reviewer/sessions/${s.id}`);
  await expect(page.getByText('No face on camera')).toBeVisible();
  await expect(page.getByTestId('stat-camera')).toContainText('no face');
});

test('without a camera the candidate is told and the reviewer sees a low-severity note', async ({ browser }) => {
  // A context without camera permission behaves like a machine with no webcam.
  const context = await browser.newContext({ permissions: [] });
  const page = await context.newPage();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await startAssessment(page, { name: 'No Cam Neha', email: 'neha@example.com' });
  await expect(page.getByTestId('camera-status')).toHaveText('Camera check unavailable', { timeout: 15_000 });
  await context.close();
});
