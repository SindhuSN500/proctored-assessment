import { useMemo } from 'react';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import 'highlight.js/styles/github.css';

hljs.registerLanguage('javascript', javascript);

/** Read-only, syntax-highlighted code with line numbers. highlight.js escapes the input. */
export default function CodeView({ code, language = 'javascript' }) {
  const html = useMemo(() => {
    if (!code) return '';
    try {
      return hljs.highlight(code, { language, ignoreIllegals: true }).value;
    } catch {
      return hljs.highlight(code, { language: 'plaintext' }).value;
    }
  }, [code, language]);

  if (!code) return <p className="muted" data-testid="no-code">No code was submitted.</p>;
  const lines = code.split('\n').length;
  return (
    <div className="codeview" data-testid="submitted-code">
      <pre className="gutter" aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre>
      <pre className="hljs"><code dangerouslySetInnerHTML={{ __html: html }} /></pre>
    </div>
  );
}
