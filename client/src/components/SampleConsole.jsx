import { useState } from 'react';

/**
 * HackerRank-style test case console under the editor: one tab per sample test
 * case with its input and expected output. Code is not executed in this app,
 * so it says so plainly instead of showing a pass/fail result.
 */
export default function SampleConsole({ samples = [] }) {
  const [active, setActive] = useState(0);
  if (!samples.length) return null;
  const s = samples[Math.min(active, samples.length - 1)];
  return (
    <section className="console" data-testid="sample-console">
      <div className="console-head">
        <span className="console-title">Test cases</span>
        <div className="console-tabs" role="tablist">
          {samples.map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === active}
              className={i === active ? 'tab active' : 'tab'}
              onClick={() => setActive(i)}
              data-testid={`sample-tab-${i}`}
            >
              Sample {i}
            </button>
          ))}
        </div>
      </div>
      <div className="console-body" role="tabpanel">
        <div>
          <span className="muted small">Input (stdin)</span>
          <pre data-testid="sample-input">{s.input}</pre>
        </div>
        <div>
          <span className="muted small">Expected output</span>
          <pre data-testid="sample-output">{s.output}</pre>
        </div>
      </div>
      <p className="muted small console-note">
        Code is not run here. Your submission is checked against these samples and additional hidden test cases.
      </p>
    </section>
  );
}
