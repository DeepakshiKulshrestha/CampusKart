// Mirrors backend/src/utils/emailDomain.js. This is only for instant feedback in the forms:
// the backend repeats the check and is the one that actually enforces it.
export const ALLOWED_DOMAIN = 'thapar.edu';

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase() : '';
}

export function isThaparEmail(value) {
  const email = normalizeEmail(value);
  if (!email || email.length > 254 || /\s/.test(email)) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || local.includes('..')) return false;
  if (!/^[a-z0-9](?:[a-z0-9._%+'-]*[a-z0-9])?$/i.test(local)) return false;
  return domain === ALLOWED_DOMAIN; // exact match: no subdomains, no lookalikes
}

export const EMAIL_RULE_MESSAGE = 'Only @thapar.edu email addresses are allowed.';

// Same rule as the backend: 8+ characters with at least one letter and one number
export function passwordProblem(password) {
  if (!password || password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 72) return 'Password must be at most 72 characters.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password must contain at least one letter and one number.';
  return '';
}
