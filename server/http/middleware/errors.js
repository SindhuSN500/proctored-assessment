import { AppError } from '../../services/errors.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  // body-parser errors (malformed JSON, oversized body)
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'malformed_json', message: 'Request body is not valid JSON' } });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'payload_too_large', message: 'Request body too large' } });
  }
  console.error(err);
  return res.status(500).json({ error: { code: 'internal_error', message: 'Unexpected server error' } });
}
