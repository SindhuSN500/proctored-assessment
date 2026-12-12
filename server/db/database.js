import Database from 'better-sqlite3';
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
];

/** Opens (or creates) the SQLite database. Use ':memory:' for tests. */
export function openDatabase(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.transaction(() => MIGRATIONS.forEach((sql) => db.exec(sql)))();
  return db;
}
