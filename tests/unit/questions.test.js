import { describe, expect, it } from 'vitest';
import { BUILT_IN_QUESTION, candidateQuestionView, QUESTION_LIMITS, validateQuestion } from '../../shared/questions.js';

const good = {
  title: 'Sum two numbers',
  statement: 'Print a + b.',
  inputFormat: 'Line 1: a\nLine 2: b\n',
  outputFormat: 'One integer.',
  constraints: ['-10^9 ≤ a, b ≤ 10^9', '  '],
  durationMinutes: 10,
  testCases: [
    { visibility: 'sample', input: '1\r\n2\r\n', output: '3\n', checks: ' 1 + 2 ' },
    { visibility: 'hidden', input: '-5\n5', output: '0' },
  ],
};

describe('validateQuestion', () => {
  it('the built-in question is valid', () => {
    expect(validateQuestion(BUILT_IN_QUESTION).errors).toBeUndefined();
  });

  it('normalizes lines, line endings, trailing whitespace and ids', () => {
    const { question } = validateQuestion(good);
    expect(question.inputFormat).toEqual(['Line 1: a', 'Line 2: b']);
    expect(question.constraints).toEqual(['-10^9 ≤ a, b ≤ 10^9']);
    expect(question.testCases).toEqual([
      { id: 'sample-1', visibility: 'sample', input: '1\n2', output: '3', checks: '1 + 2' },
      { id: 'hidden-2', visibility: 'hidden', input: '-5\n5', output: '0', checks: '' },
    ]);
  });

  it('requires at least one sample, and input and output for every case', () => {
    expect(validateQuestion({ ...good, testCases: [{ visibility: 'hidden', input: '1', output: '1' }] }).errors.testCases).toMatch(/sample/);
    expect(validateQuestion({ ...good, testCases: [{ visibility: 'sample', input: ' ', output: '' }] }).errors.testCases).toBe(
      'Test case 1: input is required, expected output is required',
    );
    expect(validateQuestion({ ...good, testCases: [{ visibility: 'public', input: '1', output: '1' }] }).errors.testCases).toMatch(/sample or hidden/);
  });

  it('bounds the time limit to whole minutes in range', () => {
    for (const bad of [4, 121, 7.5, 'abc']) expect(validateQuestion({ ...good, durationMinutes: bad }).errors.durationMinutes).toBeDefined();
    for (const ok of [5, 120, '45']) expect(validateQuestion({ ...good, durationMinutes: ok }).question.durationMinutes).toBe(Number(ok));
  });

  it('limits sizes', () => {
    const many = Array.from({ length: QUESTION_LIMITS.CASES_MAX + 1 }, () => ({ visibility: 'sample', input: '1', output: '1' }));
    expect(validateQuestion({ ...good, testCases: many }).errors.testCases).toMatch(/At most/);
    expect(validateQuestion({ ...good, title: 'x'.repeat(QUESTION_LIMITS.TITLE_MAX + 1) }).errors.title).toBeDefined();
  });

  it('candidates see samples only', () => {
    const view = candidateQuestionView({ id: 'q-1', ...validateQuestion(good).question });
    expect(view.samples).toEqual([{ input: '1\n2', output: '3', explanation: '1 + 2' }]);
    expect(JSON.stringify(view)).not.toContain('-5');
  });
});
