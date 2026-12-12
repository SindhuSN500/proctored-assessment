/**
 * Small, pure text-editing helpers for the code editor. Each takes the current
 * text and selection and returns the new text and caret position, so the
 * indentation rules can be unit tested without a browser.
 */

const leadingWhitespace = (line) => /^[ \t]*/.exec(line)[0];
const lineStartOf = (value, pos) => value.lastIndexOf('\n', pos - 1) + 1;

/** Tab: replaces the selection with one indent unit. */
export function applyTab({ value, start, end, indent }) {
  return { value: value.slice(0, start) + indent + value.slice(end), cursor: start + indent.length };
}

/** Shift+Tab: removes up to one indent unit from the start of the current line. */
export function applyOutdent({ value, start, indent }) {
  const lineStart = lineStartOf(value, start);
  const lead = leadingWhitespace(value.slice(lineStart));
  const remove = Math.min(lead.length, indent.length);
  if (!remove) return { value, cursor: start };
  return {
    value: value.slice(0, lineStart) + value.slice(lineStart + remove),
    cursor: Math.max(lineStart, start - remove),
  };
}

/**
 * Enter: keeps the current line's indentation, adds one level after an
 * opening bracket (or a trailing ':' in Python), and when the caret sits
 * between a pair like `{|}` puts the closing bracket on its own line.
 */
export function applyEnter({ value, start, end, indent, language }) {
  const lineStart = lineStartOf(value, start);
  const before = value.slice(lineStart, start);
  const lead = leadingWhitespace(before);
  const trimmed = before.trimEnd();
  const opens = /[{([]$/.test(trimmed) || (language === 'python' && trimmed.endsWith(':'));
  const inner = lead + (opens ? indent : '');

  let insert = `\n${inner}`;
  const cursor = start + insert.length;
  if (opens && /^[})\]]/.test(value.slice(end))) insert += `\n${lead}`;
  return { value: value.slice(0, start) + insert + value.slice(end), cursor };
}
