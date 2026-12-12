import crypto from 'node:crypto';
import { unauthorized } from '../../services/errors.js';

/** Candidate auth: `Authorization: Bearer <session token>` issued by /sessions/start. */
export const requireCandidate = (service) => (req, _res, next) => {
  const match = /^Bearer\s+(.+)$/i.exec(req.get('authorization') ?? '');
  req.session = service.authenticate(match?.[1]);
  next();
};

/** Reviewer auth: shared key in `x-reviewer-key`, compared in constant time. */
export const requireReviewer = (reviewerKey) => {
  const expected = Buffer.from(reviewerKey);
  return (req, _res, next) => {
    const given = Buffer.from(req.get('x-reviewer-key') ?? '');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw unauthorized();
    next();
  };
};
