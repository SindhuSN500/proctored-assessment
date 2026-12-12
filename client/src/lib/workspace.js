import { DEFAULT_LANGUAGE, getLanguage, isSupportedLanguage, LEGACY_LANGUAGE } from '../../../shared/languages.js';

/**
 * The candidate's workspace: the selected language plus one draft per language.
 * Pure functions with immutable updates, so switching languages can be unit
 * tested and never loses code. A language with no draft shows its starter code;
 * only code the candidate actually edits is stored.
 *
 * Shape: { language: 'java', drafts: { java: '...', python: '...' } }
 */

/** Builds a workspace from storage, ignoring anything malformed or unsupported. */
export function loadWorkspace(saved, legacyDraft) {
  const ws = { language: DEFAULT_LANGUAGE, drafts: {} };
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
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

/** Discards the current language's draft, so the editor shows its starter code again. Other languages are untouched. */
export function resetCode(ws) {
  if (!(ws.language in ws.drafts)) return ws;
  const { [ws.language]: _discarded, ...rest } = ws.drafts;
  return { ...ws, drafts: rest };
}
