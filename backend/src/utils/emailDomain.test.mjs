// Run: node --test src/utils/emailDomain.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { isThaparEmail, normalizeEmail } from './emailDomain.js';

// Surrounding whitespace is trimmed by normalization, so the stored value is the clean address
const ok = ['student@thapar.edu', 'STUDENT@Thapar.EDU', '  a.b_c+d@thapar.edu  ', 'asharma_be23@thapar.edu', 'a@thapar.edu\n'];
const bad = [
  'name@gmail.com', 'name@yahoo.com', 'student@thapar.ac.in', 'student@example.edu', 'student@otheruniversity.edu',
  'a@cs.thapar.edu', 'a@thapar.edu.evil.com', 'a@notthapar.edu', 'a@thapar.edu.', 'a@@thapar.edu', 'a@thapar.edu@evil.com',
  'thapar.edu', '@thapar.edu', 'a b@thapar.edu', 'a@thapar.edu ,b@evil.com', 'a..b@thapar.edu',
  '.a@thapar.edu', 'a.@thapar.edu', '', null, undefined, 42, 'a@thapar.edu\u0000', 'a@thapar,edu', 'a@thаpar.edu',
];

test('accepts exact @thapar.edu', () => ok.forEach((e) => assert.equal(isThaparEmail(e), true, e)));
test('rejects everything else', () => bad.forEach((e) => assert.equal(isThaparEmail(e), false, String(e))));
test('normalizes', () => assert.equal(normalizeEmail('  A@Thapar.EDU '), 'a@thapar.edu'));
