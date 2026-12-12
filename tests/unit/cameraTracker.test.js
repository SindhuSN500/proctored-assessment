import { describe, expect, it } from 'vitest';
import { EVENT_TYPES } from '../../shared/constants.js';
import { createCameraTracker, createEvidenceGate, evidenceTriggerFor } from '../../client/src/lib/cameraTracker.js';

/** Drives the tracker with one detection per second, like the live loop. */
function run(frames, { start = 1_000_000 } = {}) {
  const events = [];
  let t = start;
  const tracker = createCameraTracker({ emit: (e) => events.push(e), now: () => t });
  for (const f of frames) {
    tracker.update(typeof f === 'number' ? { faces: f } : f);
    t += 1000;
  }
  return { events, tracker, at: (i) => start + i * 1000 };
}
const faces = (events) => events.filter((e) => e.type === EVENT_TYPES.FACE).map((e) => e.data.status);
const phones = (events) => events.filter((e) => e.type === EVENT_TYPES.PHONE).map((e) => e.data.status);

describe('camera tracker: faces', () => {
  it('reports one face once it has been seen for a second', () => {
    const { events, at } = run([1, 1]);
    expect(events).toEqual([{ type: EVENT_TYPES.FACE, ts: at(0), data: { status: 'present', count: 1 } }]);
  });

  it('reports a missing face only after 2 seconds, timestamped when it started', () => {
    const { events, at } = run([1, 1, 0, 0, 0, 1, 1]);
    expect(faces(events)).toEqual(['present', 'missing', 'present']);
    expect(events[1].ts).toBe(at(2));
  });

  it('ignores a one-frame dropout (blink, hand over the lens)', () => {
    const { events } = run([1, 1, 0, 1, 1, 0, 1]);
    expect(faces(events)).toEqual(['present']);
  });

  it('reports a second person and the highest count seen while confirming', () => {
    const { events } = run([1, 1, 2, 3, 3, 1, 1]);
    expect(faces(events)).toEqual(['present', 'multiple', 'present']);
    expect(events[1].data).toEqual({ status: 'multiple', count: 3 });
  });

  it('keeps timestamps strictly increasing', () => {
    const { events } = run([0, 0, 0, 1, 1, 2, 2, 2, 0, 0, 0]);
    for (let i = 1; i < events.length; i += 1) expect(events[i].ts).toBeGreaterThan(events[i - 1].ts);
  });

  it('ignores malformed detections', () => {
    const { events } = run([{ faces: -1 }, { faces: 1.5 }, { faces: undefined }]);
    expect(events).toEqual([]);
  });
});

describe('camera tracker: phones', () => {
  it('reports a phone after it has been visible for a second, then when it is gone for 2 seconds', () => {
    const { events } = run([
      { faces: 1 }, { faces: 1, phoneScore: 0.8 }, { faces: 1, phoneScore: 0.7 }, { faces: 1 }, { faces: 1 }, { faces: 1 },
    ]);
    expect(phones(events)).toEqual(['visible', 'gone']);
    expect(events.find((e) => e.type === EVENT_TYPES.PHONE).data).toEqual({ status: 'visible', score: 0.7 });
  });

  it('does not report "gone" when no phone was ever seen', () => {
    expect(phones(run([1, 1, 1, 1]).events)).toEqual([]);
  });

  it('ignores low-confidence and one-frame phone detections', () => {
    const { events } = run([{ faces: 1, phoneScore: 0.2 }, { faces: 1, phoneScore: 0.3 }, { faces: 1, phoneScore: 0.9 }, { faces: 1 }, { faces: 1 }]);
    expect(phones(events)).toEqual([]);
  });
});

describe('camera tracker: unavailable', () => {
  it('reports "unavailable" once and then ignores detections', () => {
    const events = [];
    const tracker = createCameraTracker({ emit: (e) => events.push(e), now: () => 5 });
    tracker.markUnavailable('no_camera');
    tracker.markUnavailable('no_camera');
    tracker.update({ faces: 1 });
    expect(events).toEqual([{ type: EVENT_TYPES.FACE, ts: 5, data: { status: 'unavailable', count: 0, reason: 'no_camera' } }]);
    expect(tracker.unavailable).toBe(true);
  });
});

describe('evidence snapshots', () => {
  it('a second face, a phone and an empty seat each trigger one; normal states do not', () => {
    expect(evidenceTriggerFor({ type: EVENT_TYPES.FACE, data: { status: 'multiple', count: 2 } })).toBe('multiple_faces');
    expect(evidenceTriggerFor({ type: EVENT_TYPES.PHONE, data: { status: 'visible', score: 0.8 } })).toBe('phone_detected');
    expect(evidenceTriggerFor({ type: EVENT_TYPES.FACE, data: { status: 'missing', count: 0 } })).toBe('face_missing');
    expect(evidenceTriggerFor({ type: EVENT_TYPES.FACE, data: { status: 'present', count: 1 } })).toBeNull();
    expect(evidenceTriggerFor({ type: EVENT_TYPES.PHONE, data: { status: 'gone' } })).toBeNull();
    expect(evidenceTriggerFor({ type: EVENT_TYPES.FACE, data: { status: 'unavailable' } })).toBeNull();
  });

  it('the tracker reports two faces, which triggers evidence', () => {
    const triggers = run([1, 1, 2, 2, 2, 2, 1, 1, 1]).events.map(evidenceTriggerFor).filter(Boolean);
    expect(triggers).toEqual(['multiple_faces']);
  });

  it('takes at most one evidence snapshot per problem every 10 s, separately for each problem', () => {
    let t = 0;
    const gate = createEvidenceGate({ now: () => t, gapMs: 10_000 });
    expect(gate('multiple_faces')).toBe(true);
    t = 3_000;
    expect(gate('multiple_faces')).toBe(false);
    expect(gate('phone_detected')).toBe(true);
    t = 10_000;
    expect(gate('multiple_faces')).toBe(true);
  });
});
