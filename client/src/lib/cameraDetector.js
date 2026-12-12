import { CAMERA_TRACKING } from '../../../shared/constants.js';

/**
 * Loads the on-device detector (Human: BlazeFace for faces, CenterNet/COCO for
 * objects, which includes "cell phone"). Model files are served by this app
 * from /models, so nothing is fetched from the internet during an assessment,
 * and video frames never leave the browser: only the counts are returned.
 *
 * The library is imported lazily so it is only downloaded once an assessment
 * with a working camera starts. Throws if the models cannot be loaded; the
 * caller reports tracking as unavailable in that case.
 */
export async function createCameraDetector({ modelBasePath = '/models/' } = {}) {
  const { Human } = await import('@vladmandic/human');
  const human = new Human({
    modelBasePath,
    backend: 'webgl',
    debug: false,
    warmup: 'none',
    cacheSensitivity: 0, // analyse every frame we pass in; we already throttle
    filter: { enabled: false },
    face: {
      enabled: true,
      detector: { modelPath: 'blazeface.json', rotation: false, maxDetected: 5, minConfidence: CAMERA_TRACKING.FACE_MIN_CONFIDENCE, return: false },
      mesh: { enabled: false },
      iris: { enabled: false },
      description: { enabled: false },
      emotion: { enabled: false },
      antispoof: { enabled: false },
      liveness: { enabled: false },
    },
    object: { enabled: true, modelPath: 'centernet.json', minConfidence: CAMERA_TRACKING.PHONE_MIN_CONFIDENCE, maxDetected: 10 },
    body: { enabled: false },
    hand: { enabled: false },
    gesture: { enabled: false },
    segmentation: { enabled: false },
  });
  await human.load();

  return {
    /** Analyses one video frame. Returns { faces, phoneScore } (phoneScore 0 when no phone). */
    async analyze(video) {
      const result = await human.detect(video);
      const phones = (result.object ?? []).filter((o) => o.label === 'cell phone');
      return {
        faces: (result.face ?? []).length,
        phoneScore: phones.reduce((best, o) => Math.max(best, o.score ?? 0), 0),
      };
    },
  };
}
