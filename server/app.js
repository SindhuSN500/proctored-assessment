import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { SUBMISSION_GRACE_MS } from '../shared/constants.js';
import { createSessionRepository } from './db/sessionRepository.js';
import { createSessionService } from './services/sessionService.js';
import { createQuestionRepository } from './db/questionRepository.js';
import { createQuestionService } from './services/questionService.js';
import { candidateRoutes } from './http/routes/candidate.js';
import { reviewerRoutes } from './http/routes/reviewer.js';
import { errorHandler, notFoundHandler } from './http/middleware/errors.js';

export const systemClock = { now: () => Date.now() };

/**
 * Builds the Express app from injected dependencies (database, clock, config),
 * so tests can run it against ':memory:' with a fake clock.
 */
export function createApp({ db, clock = systemClock, config = {}, staticDir } = {}) {
  const cfg = {
    durationMs: config.durationMs, // unset: each question's own time limit
    graceMs: config.graceMs ?? SUBMISSION_GRACE_MS,
    reviewerKey: config.reviewerKey ?? 'reviewer-demo-key',
  };
  const questions = createQuestionRepository(db);
  questions.seedIfEmpty(clock.now());
  const service = createSessionService({ repo: createSessionRepository(db), questions, clock, config: cfg, random: config.random });
  const questionService = createQuestionService({ questions, clock });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true, serverNow: clock.now() }));
  app.use('/api/sessions', candidateRoutes(service));
  app.use('/api/reviewer', reviewerRoutes(service, questionService, cfg.reviewerKey));
  app.use('/api', notFoundHandler);

  // In production the built React app is served from the same origin.
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
