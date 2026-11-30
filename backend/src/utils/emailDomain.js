// Campus Cart is exclusive to the Thapar community: students must use a @thapar.edu address.
// Strict comparison on the part after the single "@": no subdomains (a@cs.thapar.edu), no lookalikes
// (a@thapar.edu.evil.com, a@notthapar.edu, a@thapar.ac.in), no second "@", no whitespace.

const ALLOWED_DOMAIN = 'thapar.edu';
// One "@", a non-empty local part of normal mailbox characters, nothing after the domain.
const LOCAL_PART = /^[a-z0-9](?:[a-z0-9._%+'-]*[a-z0-9])?$/i;

function normalizeEmail(value) {
  return typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase() : '';
}

function isThaparEmail(value) {
  const email = normalizeEmail(value);
  if (!email || email.length > 254 || /\s/.test(email)) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (local.length === 0 || local.length > 64 || local.includes('..') || !LOCAL_PART.test(local)) return false;
  return domain === ALLOWED_DOMAIN; // exact match only
}

export { ALLOWED_DOMAIN, normalizeEmail, isThaparEmail };
