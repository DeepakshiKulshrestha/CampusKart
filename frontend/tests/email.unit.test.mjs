// UNIT: frontend form validation helpers (same rules the backend enforces).
//   node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { isThaparEmail, normalizeEmail, passwordProblem, ALLOWED_DOMAIN, EMAIL_RULE_MESSAGE } from '../src/utils/email.js';

test('accepts exact @thapar.edu addresses, ignoring case and surrounding spaces', () => {
  for (const e of ['student@thapar.edu', 'STUDENT@Thapar.EDU', '  a.b_c+d@thapar.edu  ', 'asharma_be23@thapar.edu']) {
    assert.equal(isThaparEmail(e), true, e);
  }
});

test('rejects other domains, lookalikes, subdomains and malformed input', () => {
  const bad = [
    'name@gmail.com', 'student@thapar.ac.in', 'a@cs.thapar.edu', 'a@thapar.edu.evil.com', 'a@notthapar.edu', 'a@thapar.edu.',
    'a@@thapar.edu', 'a@thapar.edu@evil.com', 'thapar.edu', '@thapar.edu', 'a b@thapar.edu', 'a..b@thapar.edu',
    '.a@thapar.edu', 'a.@thapar.edu', '', null, undefined, 42, 'a@thаpar.edu', // last one: Cyrillic "а"
  ];
  for (const e of bad) assert.equal(isThaparEmail(e), false, String(e));
});

test('rejects over-long addresses', () => {
  assert.equal(isThaparEmail(`${'a'.repeat(65)}@thapar.edu`), false);
});

test('normalizeEmail lowercases and trims; non-strings become empty', () => {
  assert.equal(normalizeEmail('  A@Thapar.EDU '), 'a@thapar.edu');
  assert.equal(normalizeEmail(undefined), '');
  assert.equal(normalizeEmail(7), '');
});

test('constants', () => {
  assert.equal(ALLOWED_DOMAIN, 'thapar.edu');
  assert.match(EMAIL_RULE_MESSAGE, /@thapar\.edu/);
});

test('passwordProblem: empty string means the password is acceptable', () => {
  assert.equal(passwordProblem('Passw0rd'), '');
  assert.equal(passwordProblem('a1'.repeat(36)), ''); // 72 chars
});

test('passwordProblem: explains what is wrong', () => {
  assert.match(passwordProblem(''), /at least 8/);
  assert.match(passwordProblem(undefined), /at least 8/);
  assert.match(passwordProblem('short1'), /at least 8/);
  assert.match(passwordProblem('a1'.repeat(37)), /at most 72/);
  assert.match(passwordProblem('onlyletters'), /letter and one number/);
  assert.match(passwordProblem('1234567890'), /letter and one number/);
});

test('frontend and backend agree on the email rule', async () => {
  const backend = await import('../../backend/src/utils/emailDomain.js');
  const samples = ['a@thapar.edu', 'A@THAPAR.EDU', 'a@gmail.com', 'a@cs.thapar.edu', 'a@thapar.edu.evil.com', ' a@thapar.edu ', 'a..b@thapar.edu', '', 'x@@thapar.edu', 'a@thаpar.edu'];
  for (const s of samples) assert.equal(isThaparEmail(s), backend.isThaparEmail(s), `mismatch for ${JSON.stringify(s)}`);
});
