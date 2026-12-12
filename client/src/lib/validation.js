const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** UC-01 client-side guard: returns field errors; an empty object means the form may be sent. */
export function validateOnboarding({ name = '', email = '', webcam = false, screen = false }) {
  const errors = {};
  if (!name.trim()) errors.name = 'Please enter your name.';
  if (!email.trim()) errors.email = 'Please enter your email.';
  else if (!EMAIL.test(email.trim())) errors.email = 'That email does not look right.';
  if (!webcam || !screen) errors.consent = 'Both consents are required to start.';
  return errors;
}
