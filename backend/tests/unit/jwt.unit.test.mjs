// UNIT: JWT helpers. Needs only JWT_SECRET; no server, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { generateToken, verifyToken } from '../../src/utils/jwt.js';

process.env.JWT_SECRET = 'unit-test-secret-unit-test-secret-1234';

test('token carries id, role, tokenVersion and a jti, and verifies', () => {
  const p = verifyToken(generateToken('64b000000000000000000001', 'STUDENT', 3));
  assert.equal(p.id, '64b000000000000000000001');
  assert.equal(p.role, 'STUDENT');
  assert.equal(p.tv, 3);
  assert.ok(p.jti && p.exp > p.iat);
});

test('every token gets a unique jti (so logout can revoke one session)', () => {
  const a = verifyToken(generateToken('1', 'STUDENT'));
  const b = verifyToken(generateToken('1', 'STUDENT'));
  assert.notEqual(a.jti, b.jti);
});

test('default expiry is 7 days; JWT_EXPIRES_IN overrides it', () => {
  const p = verifyToken(generateToken('1', 'STUDENT'));
  assert.equal(p.exp - p.iat, 7 * 24 * 3600);
  process.env.JWT_EXPIRES_IN = '1h';
  const q = verifyToken(generateToken('1', 'STUDENT'));
  delete process.env.JWT_EXPIRES_IN;
  assert.equal(q.exp - q.iat, 3600);
});

test('a tampered token, a wrong-secret token and garbage are rejected', () => {
  const t = generateToken('1', 'STUDENT');
  assert.throws(() => verifyToken(t.slice(0, -2) + 'xx'));
  assert.throws(() => verifyToken(jwt.sign({ id: '1', role: 'ADMIN' }, 'other-secret')));
  assert.throws(() => verifyToken('not.a.jwt'));
});

test('alg=none and other algorithms are refused', () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: '1', role: 'ADMIN' })}.`;
  assert.throws(() => verifyToken(none));
  assert.throws(() => verifyToken(jwt.sign({ id: '1' }, process.env.JWT_SECRET, { algorithm: 'HS512' })));
});

test('an expired token is rejected', () => {
  const t = jwt.sign({ id: '1', role: 'STUDENT' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: -10 });
  assert.throws(() => verifyToken(t), /expired/i);
});

test('missing JWT_SECRET is a loud error, not a silent default', () => {
  const saved = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;
  assert.throws(() => generateToken('1', 'STUDENT'), /JWT_SECRET/);
  process.env.JWT_SECRET = saved;
});
