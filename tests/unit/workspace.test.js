import { describe, expect, it } from 'vitest';
import { getLanguage, LANGUAGES } from '../../shared/languages.js';
import { addTestCase, codeFor, loadWorkspace, removeTestCase, switchLanguage, updateTestCase, withCode } from '../../client/src/lib/workspace.js';
import { normalizeTestCases, TEST_CASE_LIMITS } from '../../shared/testCases.js';
import { applyEnter, applyOutdent, applyTab } from '../../client/src/lib/editorKeys.js';

describe('workspace: language selection and code preservation', () => {
  it('starts on Java with Java starter code', () => {
    const ws = loadWorkspace(null);
    expect(ws.language).toBe('java');
    expect(codeFor(ws)).toBe(getLanguage('java').starterCode);
  });

  it.each(LANGUAGES.map((l) => l.id))('shows %s starter code the first time it is selected', (id) => {
    const ws = switchLanguage(loadWorkspace(null), id);
    expect(codeFor(ws)).toBe(getLanguage(id).starterCode);
  });

  it('keeps each language draft separately across switches', () => {
    let ws = loadWorkspace(null);
    ws = withCode(ws, 'class Main { /* java work */ }');
    ws = switchLanguage(ws, 'python');
    expect(codeFor(ws)).toBe(getLanguage('python').starterCode);
    ws = withCode(ws, 'print("py work")');
    ws = switchLanguage(ws, 'cpp');
    ws = switchLanguage(ws, 'java');
    expect(codeFor(ws)).toBe('class Main { /* java work */ }');
    expect(codeFor(ws, 'python')).toBe('print("py work")');
    expect(codeFor(ws, 'cpp')).toBe(getLanguage('cpp').starterCode); // untouched: not stored
    expect(Object.keys(ws.drafts).sort()).toEqual(['java', 'python']);
  });

  it('keeps an intentionally emptied draft empty instead of restoring starter code', () => {
    let ws = withCode(loadWorkspace(null), '');
    ws = switchLanguage(switchLanguage(ws, 'c'), 'java');
    expect(codeFor(ws)).toBe('');
  });

  it('never mutates the previous workspace object', () => {
    const before = loadWorkspace(null);
    const frozen = JSON.stringify(before);
    switchLanguage(withCode(before, 'x'), 'python');
    expect(JSON.stringify(before)).toBe(frozen);
  });

  it('returns the same object when switching to the current language', () => {
    const ws = loadWorkspace(null);
    expect(switchLanguage(ws, 'java')).toBe(ws);
  });

  it.each([['ruby'], ['Java'], [''], [undefined]])('refuses to switch to %j', (id) => {
    expect(() => switchLanguage(loadWorkspace(null), id)).toThrow(RangeError);
  });

  it('restores a saved workspace after a refresh and drops tampered entries', () => {
    const saved = { language: 'csharp', drafts: { csharp: 'class P {}', ruby: 'puts 1', java: 42 } };
    const ws = loadWorkspace(saved);
    expect(ws).toEqual({ language: 'csharp', drafts: { csharp: 'class P {}' }, testCases: [] });
  });

  it('falls back to Java when the saved language is unsupported', () => {
    expect(loadWorkspace({ language: 'kotlin', drafts: {} }).language).toBe('java');
  });

  it('migrates a single-string draft from the previous version as JavaScript', () => {
    const ws = loadWorkspace(null, 'function twoSum() {}');
    expect(ws.language).toBe('javascript');
    expect(codeFor(ws)).toBe('function twoSum() {}');
  });
});

describe('editor indentation', () => {
  const at = (text) => ({ value: text.replace('|', ''), start: text.indexOf('|'), end: text.indexOf('|') });

  it('Tab inserts the language indent unit', () => {
    expect(applyTab({ ...at('a|b'), indent: '    ' })).toEqual({ value: 'a    b', cursor: 5 });
    expect(applyTab({ ...at('a|b'), indent: '  ' })).toEqual({ value: 'a  b', cursor: 3 });
  });

  it('Tab replaces a selection', () => {
    expect(applyTab({ value: 'abcd', start: 1, end: 3, indent: '  ' })).toEqual({ value: 'a  d', cursor: 3 });
  });

  it('Shift+Tab removes one indent unit from the line start', () => {
    expect(applyOutdent({ ...at('x\n      y|'), indent: '    ' })).toEqual({ value: 'x\n  y', cursor: 5 });
    expect(applyOutdent({ ...at('x\ny|'), indent: '    ' })).toEqual({ value: 'x\ny', cursor: 3 });
  });

  it('Enter keeps the current indentation', () => {
    expect(applyEnter({ ...at('    int x = 1;|'), indent: '    ', language: 'java' })).toEqual({ value: '    int x = 1;\n    ', cursor: 19 });
  });

  it('Enter after an opening brace indents one level and moves the closing brace down', () => {
    const r = applyEnter({ ...at('  if (a) {|}'), indent: '    ', language: 'c' });
    expect(r.value).toBe('  if (a) {\n      \n  }');
    expect(r.cursor).toBe('  if (a) {\n      '.length);
  });

  it('Enter after a colon indents only in Python', () => {
    expect(applyEnter({ ...at('def f():|'), indent: '    ', language: 'python' }).value).toBe('def f():\n    ');
    expect(applyEnter({ ...at('case 1:|'), indent: '    ', language: 'java' }).value).toBe('case 1:\n');
  });
});

describe('candidate test cases (client workspace)', () => {
  it('starts with none and adds, edits and removes cases', () => {
    let ws = loadWorkspace(null);
    expect(ws.testCases).toEqual([]);
    ws = addTestCase(addTestCase(ws));
    ws = updateTestCase(ws, 0, 'input', '4\n2 7 11 15\n9');
    ws = updateTestCase(ws, 0, 'expectedOutput', '0 1');
    ws = updateTestCase(ws, 1, 'input', '2\n1 1\n2');
    ws = removeTestCase(ws, 1);
    expect(ws.testCases).toEqual([{ input: '4\n2 7 11 15\n9', expectedOutput: '0 1' }]);
  });

  it('keeps test cases when switching language', () => {
    let ws = updateTestCase(addTestCase(loadWorkspace(null)), 0, 'input', 'x');
    ws = switchLanguage(switchLanguage(ws, 'python'), 'cpp');
    expect(ws.testCases).toEqual([{ input: 'x', expectedOutput: '' }]);
  });

  it('stops adding at the limit', () => {
    let ws = loadWorkspace(null);
    for (let i = 0; i < TEST_CASE_LIMITS.MAX_CASES + 3; i += 1) ws = addTestCase(ws);
    expect(ws.testCases).toHaveLength(TEST_CASE_LIMITS.MAX_CASES);
  });

  it('ignores edits to unknown rows or fields and clips long text', () => {
    const ws = addTestCase(loadWorkspace(null));
    expect(updateTestCase(ws, 5, 'input', 'x')).toBe(ws);
    expect(updateTestCase(ws, 0, 'code', 'x')).toBe(ws);
    const long = 'y'.repeat(TEST_CASE_LIMITS.MAX_FIELD_CHARS + 50);
    expect(updateTestCase(ws, 0, 'input', long).testCases[0].input).toHaveLength(TEST_CASE_LIMITS.MAX_FIELD_CHARS);
  });

  it('restores saved test cases after a refresh and drops malformed ones', () => {
    const saved = { language: 'java', drafts: {}, testCases: [{ input: '1', expectedOutput: '2', extra: true }, { input: 3 }, null, 'x'] };
    expect(loadWorkspace(saved).testCases).toEqual([{ input: '1', expectedOutput: '2' }]);
  });
});

describe('normalizeTestCases (shared validation used by the API)', () => {
  it('treats a missing list as no test cases', () => {
    expect(normalizeTestCases(undefined)).toEqual({ ok: true, testCases: [] });
    expect(normalizeTestCases(null)).toEqual({ ok: true, testCases: [] });
  });

  it('keeps only input and expectedOutput and drops completely blank rows', () => {
    const r = normalizeTestCases([
      { input: '4\n2 7 11 15\n9', expectedOutput: '0 1', run: true },
      { input: '   ', expectedOutput: '' },
      { input: '2\n3 3\n6' }, // expected output may be left blank
    ]);
    expect(r).toEqual({ ok: true, testCases: [{ input: '4\n2 7 11 15\n9', expectedOutput: '0 1' }, { input: '2\n3 3\n6', expectedOutput: '' }] });
  });

  it.each([
    ['not an array', { input: 'x' }, /array/],
    ['too many cases', Array.from({ length: 11 }, () => ({ input: 'x', expectedOutput: 'y' })), /At most 10/],
    ['a non-object case', ['x'], /must be an object/],
    ['non-text input', [{ input: 5, expectedOutput: '' }], /must be text/],
    ['an over-long field', [{ input: 'x'.repeat(2001), expectedOutput: '' }], /limited to 2000/],
  ])('rejects %s', (_n, raw, msg) => {
    const r = normalizeTestCases(raw);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(msg);
  });
});
