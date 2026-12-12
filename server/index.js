import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { openDatabase } from './db/database.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 3001);
const dbFile = process.env.DB_FILE ?? path.join(root, 'data', 'assessment.db');
const reviewerKey = process.env.REVIEWER_KEY ?? 'reviewer-demo-key';
// Optional overrides, used by the E2E suite to keep runs fast.
const durationMs = process.env.ASSESSMENT_DURATION_MS ? Number(process.env.ASSESSMENT_DURATION_MS) : undefined;

if (!process.env.REVIEWER_KEY) {
  console.warn('[warn] REVIEWER_KEY not set, using the demo key "reviewer-demo-key". Set it outside local development.');
}

const app = createApp({
  db: openDatabase(dbFile),
  config: { reviewerKey, durationMs },
  staticDir: process.env.NODE_ENV === 'production' ? path.join(root, 'dist') : undefined,
});

app.listen(port, () => console.log(`API listening on http://localhost:${port} (db: ${dbFile})`));
