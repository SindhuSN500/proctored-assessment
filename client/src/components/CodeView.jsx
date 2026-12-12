import { useMemo } from 'react';
import 'highlight.js/styles/github.css';
import { highlightCode } from '../lib/highlight.js';

/** Read-only, syntax-highlighted code with line numbers. highlightCode escapes the input. */
export default function CodeView({ code, language }) {
  const html = useMemo(() => (code ? highlightCode(code, language) : ''), [code, language]);

  if (!code) return <p className="muted" data-testid="no-code">No code was submitted.</p>;
  const lines = code.split('\n').length;
  return (
    <div className="codeview" data-testid="submitted-code" data-language={language ?? ''}>
      <pre className="gutter" aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre>
      <pre className="hljs"><code dangerouslySetInnerHTML={{ __html: html }} /></pre>
    </div>
  );
}
