import hljs from 'highlight.js/lib/core';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import python from 'highlight.js/lib/languages/python';
import { getLanguage } from '../../../shared/languages.js';

// Only the six supported grammars are bundled (not all ~190 highlight.js ships).
for (const [name, grammar] of Object.entries({ c, cpp, csharp, java, javascript, python })) {
  hljs.registerLanguage(name, grammar);
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

/**
 * Returns highlighted, HTML-escaped markup for `code` in a supported language
 * id (e.g. 'cpp'). Unknown languages fall back to escaped plain text, so the
 * result is always safe to render as HTML.
 */
export function highlightCode(code, languageId) {
  const grammar = getLanguage(languageId)?.highlight;
  if (!grammar) return escapeHtml(code);
  try {
    return hljs.highlight(code, { language: grammar, ignoreIllegals: true }).value;
  } catch {
    return escapeHtml(code);
  }
}
