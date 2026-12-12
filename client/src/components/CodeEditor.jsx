import { useRef } from 'react';

/**
 * Lightweight code editor: monospace textarea with line numbers, Tab inserts
 * two spaces, and no autocorrect. Deliberately dependency-free so paste
 * events are plain DOM events that are easy to capture and test.
 */
export default function CodeEditor({ value, onChange, onPaste, disabled }) {
  const gutter = useRef(null);
  const lines = value.split('\n').length;

  function onKeyDown(e) {
    if (e.key !== 'Tab' || disabled) return;
    e.preventDefault();
    const el = e.currentTarget;
    const { selectionStart: s, selectionEnd: end } = el;
    const next = `${value.slice(0, s)}  ${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
  }

  return (
    <div className={`editor ${disabled ? 'locked' : ''}`}>
      <pre className="gutter" ref={gutter} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => i + 1).join('\n')}
      </pre>
      <textarea
        aria-label="Code editor"
        data-testid="code-editor"
        value={value}
        disabled={disabled}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(e) => onChange(e.target.value)}
        onPaste={onPaste}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
        }}
      />
    </div>
  );
}
