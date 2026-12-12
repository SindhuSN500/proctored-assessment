import { describe, expect, it } from 'vitest';
import { QUESTION } from '../../shared/constants.js';
import { DEFAULT_LANGUAGE, getLanguage, isSupportedLanguage, languageLabel, LANGUAGES } from '../../shared/languages.js';

describe('language catalog', () => {
  it('supports exactly Java, Python, C, C++, JavaScript and C#, with Java first and default', () => {
    expect(LANGUAGES.map((l) => l.label)).toEqual(['Java', 'Python', 'C', 'C++', 'JavaScript', 'C#']);
    expect(DEFAULT_LANGUAGE).toBe('java');
    expect(LANGUAGES[0].id).toBe(DEFAULT_LANGUAGE);
  });

  it.each(LANGUAGES.map((l) => [l.id, l]))('%s has an id-safe key, highlighter, indent and starter code', (id, lang) => {
    expect(id).toMatch(/^[a-z]+$/);
    expect(lang.highlight).toBeTruthy();
    expect(lang.indent).toMatch(/^ +$/);
    expect(lang.starterCode.length).toBeGreaterThan(50);
    expect(lang.starterCode).toMatch(/TODO/);
    expect(lang.starterCode.endsWith('\n')).toBe(true);
  });

  it('starter code for every language reads the same three inputs from the problem statement', () => {
    for (const { starterCode } of LANGUAGES) {
      expect(starterCode).toMatch(/\bn\b/);
      expect(starterCode).toMatch(/nums/);
      expect(starterCode).toMatch(/target/);
    }
  });

  it.each([
    ['java', true],
    ['csharp', true],
    ['cpp', true],
    ['Java', false], // case-sensitive: ids, not labels
    ['C++', false],
    ['ruby', false],
    ['', false],
    [undefined, false],
    [null, false],
    [42, false],
    ['__proto__', false],
    ['constructor', false],
  ])('isSupportedLanguage(%j) is %s', (id, expected) => {
    expect(isSupportedLanguage(id)).toBe(expected);
  });

  it('looks up definitions and labels', () => {
    expect(getLanguage('cpp').label).toBe('C++');
    expect(getLanguage('nope')).toBeUndefined();
    expect(languageLabel('csharp')).toBe('C#');
    expect(languageLabel(null)).toBe('Unknown');
  });
});

describe('question is language-independent', () => {
  it('has statement, input/output format, constraints and test cases, and no per-language fields', () => {
    expect(QUESTION.statement).toBeTruthy();
    expect(QUESTION.inputFormat.length).toBeGreaterThan(0);
    expect(QUESTION.outputFormat).toBeTruthy();
    expect(QUESTION.constraints.length).toBeGreaterThan(0);
    expect(QUESTION.testCases.length).toBeGreaterThan(0);
    QUESTION.testCases.forEach((t) => expect(t).toMatchObject({ input: expect.any(String), output: expect.any(String) }));
    expect(QUESTION).not.toHaveProperty('language');
    expect(QUESTION).not.toHaveProperty('starterCode');
  });
});
