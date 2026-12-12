// Candidate-written test cases: { input, expectedOutput } pairs the candidate
// adds before submitting. They are stored with the submission and shown to
// reviewers as evidence of how the candidate tested their thinking. The app
// does not execute code, so they are never run.

export const TEST_CASE_LIMITS = Object.freeze({
  MAX_CASES: 10,
  MAX_FIELD_CHARS: 2_000,
});

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Validates and normalizes a list of test cases. Missing list = no cases.
 * Returns { ok: true, testCases } or { ok: false, error }.
 * Only `input` and `expectedOutput` are kept; cases where both are blank are
 * dropped, so an empty row the candidate never filled in is not stored.
 */
export function normalizeTestCases(raw) {
  if (raw === undefined || raw === null) return { ok: true, testCases: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'testCases must be an array' };
  if (raw.length > TEST_CASE_LIMITS.MAX_CASES) {
    return { ok: false, error: `At most ${TEST_CASE_LIMITS.MAX_CASES} test cases are allowed` };
  }
  const testCases = [];
  for (let i = 0; i < raw.length; i += 1) {
    const tc = raw[i];
    if (!isPlainObject(tc)) return { ok: false, error: `Test case ${i + 1} must be an object` };
    const { input = '', expectedOutput = '' } = tc;
    if (typeof input !== 'string' || typeof expectedOutput !== 'string') {
      return { ok: false, error: `Test case ${i + 1}: input and expectedOutput must be text` };
    }
    if (input.length > TEST_CASE_LIMITS.MAX_FIELD_CHARS || expectedOutput.length > TEST_CASE_LIMITS.MAX_FIELD_CHARS) {
      return { ok: false, error: `Test case ${i + 1}: each field is limited to ${TEST_CASE_LIMITS.MAX_FIELD_CHARS} characters` };
    }
    if (input.trim() === '' && expectedOutput.trim() === '') continue;
    testCases.push({ input, expectedOutput });
  }
  return { ok: true, testCases };
}
