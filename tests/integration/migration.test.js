import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../server/db/database.js';
import { createSessionRepository } from '../../server/db/sessionRepository.js';

const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

describe('database migration: language and test_cases columns', () => {
  it('adds the column to a database created before multi-language support, keeping old rows', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-mig-'));
    dirs.push(dir);
    const file = path.join(dir, 'old.db');

    // Schema as it was before this change (no language column) with one submitted row.
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE sessions (
      id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, candidate_name TEXT NOT NULL,
      candidate_email TEXT NOT NULL, consent_at INTEGER NOT NULL, question_id TEXT NOT NULL,
      started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, submitted_at INTEGER,
      submission_id TEXT, submission_reason TEXT, submission_timing TEXT, code TEXT)`);
    old.prepare(`INSERT INTO sessions VALUES ('s1','h','Ana','a@b.co',1,'q',1,2,2,'sub-1','manual','on_time','x')`).run();
    old.close();

    const db = openDatabase(file);
    const columns = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
    expect(columns).toContain('language');
    expect(columns).toContain('test_cases');
    const s = createSessionRepository(db).findById('s1');
    expect(s).toMatchObject({ code: 'x', language: null, testCases: [] });
    db.close();

    // Opening again must not try to add the column twice.
    expect(() => openDatabase(file).close()).not.toThrow();
  });
});
