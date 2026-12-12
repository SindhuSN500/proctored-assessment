import { DEFAULT_LANGUAGE, getLanguage, isSupportedLanguage, LEGACY_LANGUAGE } from '../../../shared/languages.js';
import { TEST_CASE_LIMITS } from '../../../shared/testCases.js';

/**
 * The candidate's workspace: the selected language plus one draft per language.
 * Pure functions with immutable updates, so switching languages can be unit
 * tested and never loses code. A language with no draft shows its starter code;
 * only code the candidate actually edits is stored.
 *
 * Shape: { language: 'java', drafts: { java: '...', python: '...' }, testCases: [{ input, expectedOutput }] }
 * Test cases belong to the problem, not a language, so they survive language switches.
 */

/** Builds a workspace from storage, ignoring anything malformed or unsupported. */
export function loadWorkspace(saved, legacyDraft) {
  const ws = { language: DEFAULT_LANGUAGE, drafts: {}, testCases: [] };
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    if (Array.isArray(saved.testCases)) {
      ws.testCases = saved.testCases
        .filter((tc) => tc && typeof tc.input === 'string' && typeof tc.expectedOutput === 'string')
        .slice(0, TEST_CASE_LIMITS.MAX_CASES)
        .map(({ input, expectedOutput }) => ({ input, expectedOutput }));
    }
    if (isSupportedLanguage(saved.language)) ws.language = saved.language;
    if (saved.drafts && typeof saved.drafts === 'object') {
      for (const [lang, code] of Object.entries(saved.drafts)) {
        if (isSupportedLanguage(lang) && typeof code === 'string') ws.drafts[lang] = code;
      }
    }
    return ws;
  }
  // A single-string draft saved by the pre-multi-language version was JavaScript.
  if (typeof legacyDraft === 'string') {
    ws.language = LEGACY_LANGUAGE;
    ws.drafts[LEGACY_LANGUAGE] = legacyDraft;
  }
  return ws;
}

/** Code shown for a language: the candidate's draft, or the starter code. */
export function codeFor(ws, language = ws.language) {
  return ws.drafts[language] ?? getLanguage(language)?.starterCode ?? '';
}

/** Records an edit to the current language's draft. */
export function withCode(ws, code) {
  return { ...ws, drafts: { ...ws.drafts, [ws.language]: code } };
}

/** Switches language. Other drafts are untouched; returns the same object for a no-op. */
export function switchLanguage(ws, next) {
  if (!isSupportedLanguage(next)) throw new RangeError(`Unsupported language: ${String(next)}`);
  if (next === ws.language) return ws;
  return { ...ws, language: next };
}

/** Adds an empty test case, up to the limit (returns the same object when full). */
export function addTestCase(ws) {
  if (ws.testCases.length >= TEST_CASE_LIMITS.MAX_CASES) return ws;
  return { ...ws, testCases: [...ws.testCases, { input: '', expectedOutput: '' }] };
}

/** Edits one field ('input' or 'expectedOutput') of one test case. */
export function updateTestCase(ws, index, field, value) {
  if (!['input', 'expectedOutput'].includes(field) || !ws.testCases[index]) return ws;
  const clipped = String(value).slice(0, TEST_CASE_LIMITS.MAX_FIELD_CHARS);
  return { ...ws, testCases: ws.testCases.map((tc, i) => (i === index ? { ...tc, [field]: clipped } : tc)) };
}

export function removeTestCase(ws, index) {
  return { ...ws, testCases: ws.testCases.filter((_, i) => i !== index) };
}
