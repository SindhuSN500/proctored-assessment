import { describe, expect, it } from 'vitest';
import { QUESTION, sampleTestCases } from '../../shared/constants.js';

/** Parses the input format from the statement: n, then n integers, then target. */
function parseInput(text) {
  const lines = text.split('\n');
  const n = Number(lines[0]);
  const nums = lines[1].trim().split(/\s+/).map(Number);
  const target = Number(lines[2]);
  return { lines, n, nums, target };
}

/** Every valid answer (i < j). A well-formed case has exactly one. */
function allPairs(nums, target) {
  const pairs = [];
  for (let i = 0; i < nums.length; i += 1) {
    for (let j = i + 1; j < nums.length; j += 1) if (nums[i] + nums[j] === target) pairs.push(`${i} ${j}`);
  }
  return pairs;
}

describe('problem test cases', () => {
  const cases = QUESTION.testCases;

  it('has unique ids, at least 2 sample and 3 hidden cases', () => {
    expect(new Set(cases.map((t) => t.id)).size).toBe(cases.length);
    expect(cases.filter((t) => t.visibility === 'sample').length).toBeGreaterThanOrEqual(2);
    expect(cases.filter((t) => t.visibility === 'hidden').length).toBeGreaterThanOrEqual(3);
    cases.forEach((t) => {
      expect(['sample', 'hidden']).toContain(t.visibility);
      expect(t.checks).toBeTruthy();
    });
  });

  it.each(cases.map((t) => [t.id, t]))('%s follows the input format and constraints', (_id, t) => {
    const { lines, n, nums, target } = parseInput(t.input);
    expect(lines).toHaveLength(3);
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(1e5);
    expect(nums).toHaveLength(n);
    for (const v of [...nums, target]) {
      expect(Number.isInteger(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThanOrEqual(1e9);
    }
  });

  it.each(cases.map((t) => [t.id, t]))('%s has exactly one answer, and it is the expected output', (_id, t) => {
    const { nums, target } = parseInput(t.input);
    expect(allPairs(nums, target)).toEqual([t.output]);
    expect(t.output).toMatch(/^\d+ \d+$/); // "i j" separated by a single space, as the output format says
  });

  it('only sample cases are exposed as samples', () => {
    expect(sampleTestCases().map((t) => t.id)).toEqual(['sample-1', 'sample-2']);
  });
});
