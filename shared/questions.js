import { QUESTION } from './constants.js';

/**
 * Questions reviewers can add. One is picked at random for each new attempt.
 * The shape matches the built-in question (shared/constants.js QUESTION):
 * test cases are { id, visibility: 'sample' | 'hidden', input, output, checks }.
 * Sample cases are shown to candidates; hidden cases only to reviewers.
 */
export const QUESTION_LIMITS = Object.freeze({
  TITLE_MAX: 120,
  STATEMENT_MAX: 10_000,
  FORMAT_LINE_MAX: 500,
  FORMAT_LINES_MAX: 20,
  CONSTRAINTS_MAX: 20,
  CASES_MAX: 30,
  CASE_TEXT_MAX: 5_000,
  CHECKS_MAX: 300,
  MIN_MINUTES: 5,
  MAX_MINUTES: 120,
});

export const DEFAULT_DURATION_MINUTES = 15;

/** The original question, stored as the first entry of the bank. */
export const BUILT_IN_QUESTION = Object.freeze({
  id: QUESTION.id,
  title: QUESTION.title,
  statement: QUESTION.statement,
  inputFormat: [...QUESTION.inputFormat],
  outputFormat: QUESTION.outputFormat,
  constraints: [...QUESTION.constraints],
  testCases: QUESTION.testCases.map((t) => ({ ...t })),
  durationMinutes: DEFAULT_DURATION_MINUTES,
});

/** Accepts a list or a block of text (one entry per line); drops blank lines. */
function lines(value) {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\r?\n/) : [];
  return list.map((l) => (typeof l === 'string' ? l.trim() : '')).filter(Boolean);
}

const text = (v) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n') : '');

/**
 * Checks and normalizes a question from the reviewer form or API.
 * Returns { question } or { errors: { field: message } }.
 */
export function validateQuestion(input) {
  const L = QUESTION_LIMITS;
  const errors = {};
  const title = text(input?.title).trim();
  const statement = text(input?.statement).trim();
  const inputFormat = lines(input?.inputFormat);
  const outputFormat = text(input?.outputFormat).trim();
  const constraints = lines(input?.constraints);
  const durationMinutes = Number(input?.durationMinutes ?? DEFAULT_DURATION_MINUTES);

  if (!title) errors.title = 'Title is required';
  else if (title.length > L.TITLE_MAX) errors.title = `Title must be at most ${L.TITLE_MAX} characters`;
  if (!statement) errors.statement = 'Problem statement is required';
  else if (statement.length > L.STATEMENT_MAX) errors.statement = `Statement must be at most ${L.STATEMENT_MAX} characters`;
  if (!inputFormat.length) errors.inputFormat = 'Describe the input format (one line per row)';
  else if (inputFormat.length > L.FORMAT_LINES_MAX || inputFormat.some((l) => l.length > L.FORMAT_LINE_MAX)) {
    errors.inputFormat = `At most ${L.FORMAT_LINES_MAX} lines of ${L.FORMAT_LINE_MAX} characters`;
  }
  if (!outputFormat) errors.outputFormat = 'Describe the output format';
  else if (outputFormat.length > L.FORMAT_LINE_MAX * 4) errors.outputFormat = 'Output format is too long';
  if (constraints.length > L.CONSTRAINTS_MAX || constraints.some((l) => l.length > L.FORMAT_LINE_MAX)) {
    errors.constraints = `At most ${L.CONSTRAINTS_MAX} constraints of ${L.FORMAT_LINE_MAX} characters`;
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < L.MIN_MINUTES || durationMinutes > L.MAX_MINUTES) {
    errors.durationMinutes = `Time limit must be a whole number of minutes from ${L.MIN_MINUTES} to ${L.MAX_MINUTES}`;
  }

  const rawCases = Array.isArray(input?.testCases) ? input.testCases : [];
  const caseErrors = [];
  const testCases = rawCases.map((c, i) => {
    const visibility = c?.visibility === 'hidden' ? 'hidden' : c?.visibility === 'sample' ? 'sample' : null;
    const caseInput = text(c?.input).replace(/\s+$/, '');
    const output = text(c?.output).replace(/\s+$/, '');
    const checks = text(c?.checks).trim();
    const problems = [];
    if (!visibility) problems.push('choose sample or hidden');
    if (!caseInput.trim()) problems.push('input is required');
    if (!output.trim()) problems.push('expected output is required');
    if (caseInput.length > L.CASE_TEXT_MAX || output.length > L.CASE_TEXT_MAX) problems.push(`input and output are limited to ${L.CASE_TEXT_MAX} characters`);
    if (checks.length > L.CHECKS_MAX) problems.push(`note is limited to ${L.CHECKS_MAX} characters`);
    if (problems.length) caseErrors.push(`Test case ${i + 1}: ${problems.join(', ')}`);
    return { id: `${visibility ?? 'case'}-${i + 1}`, visibility, input: caseInput, output, checks };
  });
  if (caseErrors.length) errors.testCases = caseErrors.join('. ');
  else if (!testCases.some((t) => t.visibility === 'sample')) errors.testCases = 'Add at least one sample test case (shown to candidates)';
  else if (testCases.length > L.CASES_MAX) errors.testCases = `At most ${L.CASES_MAX} test cases`;

  if (Object.keys(errors).length) return { errors };
  return { question: { title, statement, inputFormat, outputFormat, constraints, testCases, durationMinutes } };
}

/** What a candidate is shown: no hidden test cases. */
export function candidateQuestionView(q) {
  return {
    id: q.id,
    title: q.title,
    statement: q.statement,
    inputFormat: q.inputFormat,
    outputFormat: q.outputFormat,
    constraints: q.constraints,
    durationMinutes: q.durationMinutes ?? DEFAULT_DURATION_MINUTES,
    samples: q.testCases.filter((t) => t.visibility === 'sample').map(({ input, output, checks }) => ({ input, output, explanation: checks })),
  };
}
