import { useLayoutEffect, useMemo, useRef } from 'react';
import { getLanguage } from '../../../shared/languages.js';
import { applyEnter, applyOutdent, applyTab } from '../lib/editorKeys.js';
import { highlightCode } from '../lib/highlight.js';

/**
 * Lightweight code editor: a transparent <textarea> on top of a highlighted
 * <pre> (same font, padding and scroll position), plus line numbers and
 * language-aware indentation. The textarea stays the real input, so paste
 * events remain plain DOM events that telemetry can capture and tests can drive.
 *
 * Changing `value` programmatically (e.g. loading starter code on a language
 * switch) never fires a paste event, so it cannot create a clipboard violation.
 */
export default function CodeEditor({ value, onChange, onPaste, disabled, language }) {
  const gutter = useRef(null);
  const layer = useRef(null);
  const textarea = useRef(null);
  const pendingCursor = useRef(null);
  const lines = value.split('\n').length;
  const indent = getLanguage(language)?.indent ?? '  ';
  // Trailing newline keeps the highlighted layer as tall as the textarea's last line.
  const html = useMemo(() => `${highlightCode(value, language)}\n`, [value, language]);

  // Restore the caret synchronously after React writes the new value, before
  // the next keystroke can arrive. (Doing it in requestAnimationFrame let fast
  // typing land at the old caret position: see docs/BUG_LOG.md, BUG-08.)
  useLayoutEffect(() => {
    if (pendingCursor.current == null || !textarea.current) return;
    textarea.current.setSelectionRange(pendingCursor.current, pendingCursor.current);
    pendingCursor.current = null;
  }, [value]);

  function commit(next) {
    pendingCursor.current = next.cursor;
    onChange(next.value);
  }

  function onKeyDown(e) {
    if (disabled || e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.currentTarget;
    const sel = { value, start: el.selectionStart, end: el.selectionEnd, indent, language };
    if (e.key === 'Tab') {
      e.preventDefault();
      commit(e.shiftKey ? applyOutdent(sel) : applyTab(sel));
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commit(applyEnter(sel));
    }
  }

  function syncScroll(e) {
    const { scrollTop, scrollLeft } = e.currentTarget;
    if (gutter.current) gutter.current.scrollTop = scrollTop;
    if (layer.current) {
      layer.current.scrollTop = scrollTop;
      layer.current.scrollLeft = scrollLeft;
    }
  }

  return (
    <div className={`editor ${disabled ? 'locked' : ''}`} data-language={language}>
      <pre className="gutter" ref={gutter} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => i + 1).join('\n')}
      </pre>
      <div className="code-area">
        <pre className="code-layer" ref={layer} aria-hidden="true" data-testid="editor-highlight">
          <code dangerouslySetInnerHTML={{ __html: html }} />
        </pre>
        <textarea
          aria-label="Code editor"
          data-testid="code-editor"
          ref={textarea}
          value={value}
          disabled={disabled}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          onChange={(e) => onChange(e.target.value)}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          onScroll={syncScroll}
        />
      </div>
    </div>
  );
}
