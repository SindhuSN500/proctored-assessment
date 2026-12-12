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
  staticDir: path.join(root, 'dist'), 
});

// Express 5 passes listen errors (e.g. EADDRINUSE) to this callback instead of
// throwing, so check it: otherwise a busy port looks like a successful start.
app.listen(port, (err) => {
  if (err) {
    console.error(
      err.code === 'EADDRINUSE'
        ? `[error] Port ${port} is already in use. Stop the other server (or set PORT) and try again.`
        : `[error] Could not start the API: ${err.message}`,
    );
    process.exit(1);
  }
  console.log(`API listening on http://localhost:${port} (db: ${dbFile})`);
});
