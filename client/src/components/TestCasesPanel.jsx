import { TEST_CASE_LIMITS } from '../../../shared/testCases.js';

/**
 * Lets the candidate write their own test cases (input + expected output)
 * before submitting. They are submitted with the code and shown to reviewers;
 * they are not executed. Typing or pasting here is not editor activity, so it
 * is not logged as a clipboard event.
 */
export default function TestCasesPanel({ testCases, onAdd, onChange, onRemove, disabled }) {
  const full = testCases.length >= TEST_CASE_LIMITS.MAX_CASES;
  return (
    <section className="testcases" data-testid="testcases">
      <div className="row-between">
        <div>
          <h3>Your test cases</h3>
          <p className="muted small">
            Optional. Add inputs (in the input format above) and the output you expect. They are submitted with your code for the reviewer; they are not run.
          </p>
        </div>
        <button type="button" onClick={onAdd} disabled={disabled || full} data-testid="add-testcase">
          + Add test case
        </button>
      </div>
      {testCases.length === 0 && <p className="muted small" data-testid="no-testcases">No test cases yet.</p>}
      {testCases.map((tc, i) => (
        // Index keys are fine: rows are only appended or removed, never reordered.
        <div className="testcase" key={i} data-testid="testcase">
          <span className="testcase-no">#{i + 1}</span>
          <label>
            <span className="muted small">Input</span>
            <textarea
              rows={3}
              value={tc.input}
              disabled={disabled}
              spellCheck={false}
              maxLength={TEST_CASE_LIMITS.MAX_FIELD_CHARS}
              aria-label={`Test case ${i + 1} input`}
              onChange={(e) => onChange(i, 'input', e.target.value)}
            />
          </label>
          <label>
            <span className="muted small">Expected output</span>
            <textarea
              rows={3}
              value={tc.expectedOutput}
              disabled={disabled}
              spellCheck={false}
              maxLength={TEST_CASE_LIMITS.MAX_FIELD_CHARS}
              aria-label={`Test case ${i + 1} expected output`}
              onChange={(e) => onChange(i, 'expectedOutput', e.target.value)}
            />
          </label>
          <button type="button" className="link-btn" onClick={() => onRemove(i)} disabled={disabled} aria-label={`Remove test case ${i + 1}`}>
            Remove
          </button>
        </div>
      ))}
      {full && <p className="muted small">Maximum of {TEST_CASE_LIMITS.MAX_CASES} test cases reached.</p>}
    </section>
  );
}
