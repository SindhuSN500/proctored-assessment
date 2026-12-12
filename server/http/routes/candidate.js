import { Router } from 'express';
import { requireCandidate } from '../middleware/auth.js';

export function candidateRoutes(service) {
  const router = Router();
  const auth = requireCandidate(service);

  router.post('/start', (req, res) => {
    res.status(201).json(service.start(req.body));
  });

  // Lets a refreshed tab resume with the server's deadline (not a fresh 15:00).
  router.get('/current', auth, (req, res) => {
    res.json(service.current(req.session));
  });

  router.post('/events', auth, (req, res) => {
    res.status(202).json(service.recordEvents(req.session, req.body));
  });

  router.post('/submit', auth, (req, res) => {
    const { replayed, result } = service.submit(req.session, req.body);
    res.status(replayed ? 200 : 201).set('Idempotent-Replayed', String(replayed)).json(result);
  });

  return router;
}
