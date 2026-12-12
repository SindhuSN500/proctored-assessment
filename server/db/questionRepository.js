import { BUILT_IN_QUESTION } from '../../shared/questions.js';

/**
 * The question bank. Each row keeps the question as JSON plus an `active`
 * switch: only active questions are given to new candidates.
 */
export function createQuestionRepository(db) {
  const stmt = {
    count: db.prepare('SELECT COUNT(*) AS n FROM questions'),
    insert: db.prepare('INSERT INTO questions (id, data, active, created_at, updated_at) VALUES (@id, @data, @active, @now, @now)'),
    update: db.prepare('UPDATE questions SET data = @data, active = @active, updated_at = @now WHERE id = @id'),
    remove: db.prepare('DELETE FROM questions WHERE id = ?'),
    byId: db.prepare('SELECT * FROM questions WHERE id = ?'),
    all: db.prepare('SELECT * FROM questions ORDER BY created_at, id'),
    active: db.prepare('SELECT * FROM questions WHERE active = 1 ORDER BY created_at, id'),
    usage: db.prepare('SELECT question_id AS id, COUNT(*) AS n FROM sessions GROUP BY question_id'),
  };
  const toQuestion = (row) => (row ? { ...JSON.parse(row.data), id: row.id, active: row.active === 1, createdAt: row.created_at, updatedAt: row.updated_at } : null);
  const strip = ({ id, active, createdAt, updatedAt, ...rest }) => rest;

  return {
    /** A new database starts with the built-in question so the app works out of the box. */
    seedIfEmpty(now) {
      if (stmt.count.get().n > 0) return;
      stmt.insert.run({ id: BUILT_IN_QUESTION.id, data: JSON.stringify(strip(BUILT_IN_QUESTION)), active: 1, now });
    },
    create(id, question, active, now) {
      stmt.insert.run({ id, data: JSON.stringify(strip(question)), active: active ? 1 : 0, now });
      return toQuestion(stmt.byId.get(id));
    },
    update(id, question, active, now) {
      stmt.update.run({ id, data: JSON.stringify(strip(question)), active: active ? 1 : 0, now });
      return toQuestion(stmt.byId.get(id));
    },
    remove: (id) => Number(stmt.remove.run(id).changes) > 0,
    findById: (id) => toQuestion(stmt.byId.get(id)),
    all: () => stmt.all.all().map(toQuestion),
    active: () => stmt.active.all().map(toQuestion),
    usageCounts: () => Object.fromEntries(stmt.usage.all().map((r) => [r.id, Number(r.n)])),
  };
}
