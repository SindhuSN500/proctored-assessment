import { Router } from 'express';
import { requireReviewer } from '../middleware/auth.js';

export function reviewerRoutes(service, questions, reviewerKey) {
  const router = Router();
  router.use(requireReviewer(reviewerKey));
  router.get('/sessions', (_req, res) => res.json({ sessions: service.listForReviewer() }));
  router.get('/sessions/:id', (req, res) => res.json(service.detailForReviewer(req.params.id)));

  // Question bank.
  router.get('/questions', (_req, res) => res.json({ questions: questions.list() }));
  router.post('/questions', (req, res) => res.status(201).json(questions.create(req.body)));
  router.get('/questions/:id', (req, res) => res.json(questions.get(req.params.id)));
  router.put('/questions/:id', (req, res) => res.json(questions.update(req.params.id, req.body)));
  router.patch('/questions/:id', (req, res) => res.json(questions.setActive(req.params.id, req.body?.active)));
  router.delete('/questions/:id', (req, res) => {
    questions.remove(req.params.id);
    res.status(204).end();
  });
  return router;
}
