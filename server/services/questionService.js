import crypto from 'node:crypto';
import { validateQuestion } from '../../shared/questions.js';
import { AppError, badRequest, conflict, notFound } from './errors.js';

/** Reviewer-side management of the question bank. */
export function createQuestionService({ questions, clock }) {
  const withUsage = (q, usage) => ({ ...q, attempts: usage[q.id] ?? 0 });

  const parse = (input) => {
    const { question, errors } = validateQuestion(input);
    if (errors) throw badRequest('Invalid question', errors);
    return question;
  };

  return {
    list() {
      const usage = questions.usageCounts();
      return questions.all().map((q) => withUsage(q, usage));
    },
    get(id) {
      const q = questions.findById(id);
      if (!q) throw notFound('Question not found');
      return withUsage(q, questions.usageCounts());
    },
    create(input) {
      const question = parse(input);
      const id = `q-${crypto.randomBytes(5).toString('hex')}`;
      return withUsage(questions.create(id, question, input?.active !== false, clock.now()), {});
    },
    /** Edits apply to new attempts only: each attempt keeps a copy of the question it was given. */
    update(id, input) {
      const existing = questions.findById(id);
      if (!existing) throw notFound('Question not found');
      const question = parse(input);
      const active = typeof input?.active === 'boolean' ? input.active : existing.active;
      return withUsage(questions.update(id, question, active, clock.now()), questions.usageCounts());
    },
    /** Switching on/off only, without re-sending the whole question. */
    setActive(id, active) {
      const existing = questions.findById(id);
      if (!existing) throw notFound('Question not found');
      if (typeof active !== 'boolean') throw badRequest('active must be true or false');
      const { id: _id, active: _a, createdAt, updatedAt, ...question } = existing;
      return withUsage(questions.update(id, question, active, clock.now()), questions.usageCounts());
    },
    /** A question that candidates have already been given is kept for their records: switch it off instead. */
    remove(id) {
      if (!questions.findById(id)) throw notFound('Question not found');
      if ((questions.usageCounts()[id] ?? 0) > 0) {
        throw conflict('question_in_use', 'Candidates have already been given this question. Switch it off instead of deleting it.');
      }
      questions.remove(id);
    },
  };
}

export const noQuestions = () =>
  new AppError(503, 'no_active_questions', 'No questions are available right now. A reviewer needs to switch at least one question on.');
