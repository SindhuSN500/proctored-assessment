import { Router } from 'express';
import { requireReviewer } from '../middleware/auth.js';

export function reviewerRoutes(service, reviewerKey) {
  const router = Router();
  router.use(requireReviewer(reviewerKey));
  router.get('/sessions', (_req, res) => res.json({ sessions: service.listForReviewer() }));
  router.get('/sessions/:id', (req, res) => res.json(service.detailForReviewer(req.params.id)));
  return router;
}
