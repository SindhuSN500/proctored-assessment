import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS sessions (
     id                TEXT PRIMARY KEY,
     token_hash        TEXT NOT NULL UNIQUE,
     candidate_name    TEXT NOT NULL,
     candidate_email   TEXT NOT NULL,
     consent_at        INTEGER NOT NULL,
     question_id       TEXT NOT NULL,
     started_at        INTEGER NOT NULL,
     expires_at        INTEGER NOT NULL,
     submitted_at      INTEGER,
     submission_id     TEXT,
     submission_reason TEXT CHECK (submission_reason IN ('manual','auto') OR submission_reason IS NULL),
     submission_timing TEXT,
     code              TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_email ON sessions(candidate_email)`,
  `CREATE TABLE IF NOT EXISTS events (
     id              INTEGER PRIMARY KEY AUTOINCREMENT,
     session_id      TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
     client_event_id TEXT NOT NULL,
     type            TEXT NOT NULL,
     client_ts       INTEGER,
     server_ts       INTEGER NOT NULL,
     data            TEXT NOT NULL,
     UNIQUE (session_id, client_event_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id, client_ts)`,
  // Question bank (reviewers add questions; one is picked at random per attempt).
  `CREATE TABLE IF NOT EXISTS questions (
     id         TEXT PRIMARY KEY,
     data       TEXT NOT NULL,
     active     INTEGER NOT NULL DEFAULT 1,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   )`,
];

/**
 * Additive column migrations, applied to new and existing databases alike.
 * `language` arrived with multi-language support; rows written before it stay
 * NULL and are read as the legacy language (see shared/languages.js).
 */
const COLUMN_MIGRATIONS = [
  { table: 'sessions', column: 'language', definition: 'TEXT' },
  // Copy of the question as the candidate got it, so later edits never change a past attempt.
  // NULL on rows from before the question bank: those all used the built-in question.
  { table: 'sessions', column: 'question_json', definition: 'TEXT' },
];

function ensureColumns(db) {
  for (const { table, column, definition } of COLUMN_MIGRATIONS) {
    const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
    if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/** Runs fn inside a transaction: commits on success, rolls back on any error. */
export function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Opens (or creates) the SQLite database with Node's built-in driver
 * (node:sqlite, Node 22.13+), so there is no native module to compile.
 * Use ':memory:' for tests.
 */
export function openDatabase(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  transaction(db, () => {
    MIGRATIONS.forEach((sql) => db.exec(sql));
    ensureColumns(db);
  });
  return db;
}