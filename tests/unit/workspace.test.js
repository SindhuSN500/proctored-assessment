import { describe, expect, it } from 'vitest';
import { getLanguage, LANGUAGES } from '../../shared/languages.js';
import { codeFor, loadWorkspace, resetCode, switchLanguage, withCode } from '../../client/src/lib/workspace.js';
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

  it('reset discards only the current language draft, bringing back its starter code', () => {
    let ws = withCode(loadWorkspace(null), '// java work');
    ws = withCode(switchLanguage(ws, 'python'), '# python work');
    ws = resetCode(ws);
    expect(codeFor(ws)).toBe(getLanguage('python').starterCode);
    expect(codeFor(ws, 'java')).toBe('// java work');
    expect(resetCode(ws)).toBe(ws); // nothing left to reset: same object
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
    expect(ws).toEqual({ language: 'csharp', drafts: { csharp: 'class P {}' } });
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
