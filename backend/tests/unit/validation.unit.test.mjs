// UNIT: request validation schemas (zod). Pure functions, no server or database.
//   node --test tests/unit
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerSchema, loginSchema, resetPasswordSchema, emailOnlySchema, startConversationSchema, sendMessageSchema,
  updateMeSchema, createProductSchema, productQuerySchema, pricePredictionSchema, productIdBodySchema,
} from '../../src/utils/validation.js';

const ok = (schema, v) => schema.safeParse(v);
const fieldsOf = (r) => r.error.issues.map((i) => i.path.join('.'));
const validId = 'a'.repeat(24);

test.describe('registerSchema', () => {
  const base = { name: 'Alice Test', email: 'alice@thapar.edu', password: 'Passw0rd!' };

  test('accepts a valid student and normalizes the email', () => {
    const r = ok(registerSchema, { ...base, email: '  ALICE@Thapar.EDU ' });
    assert.equal(r.success, true);
    assert.equal(r.data.email, 'alice@thapar.edu');
  });
  test('never lets the client choose a role (stripped)', () => {
    const r = ok(registerSchema, { ...base, role: 'ADMIN' });
    assert.equal(r.success, true);
    assert.equal('role' in r.data, false);
  });
  test('rejects every non-thapar domain', () => {
    for (const email of ['a@gmail.com', 'a@thapar.ac.in', 'a@cs.thapar.edu', 'a@thapar.edu.evil.com', 'a@notthapar.edu']) {
      assert.equal(ok(registerSchema, { ...base, email }).success, false, email);
    }
  });
  test('password rules: length 8-72, a letter and a number', () => {
    for (const password of ['short1', 'allletters', '12345678', 'a1'.repeat(37)]) {
      assert.equal(ok(registerSchema, { ...base, password }).success, false, password);
    }
    assert.equal(ok(registerSchema, { ...base, password: 'abcdefg1' }).success, true);
    assert.equal(ok(registerSchema, { ...base, password: 'a1'.repeat(36) }).success, true); // exactly 72
  });
  test('name rules', () => {
    assert.equal(ok(registerSchema, { ...base, name: 'A' }).success, false);
    assert.equal(ok(registerSchema, { ...base, name: 'x'.repeat(61) }).success, false);
    assert.equal(ok(registerSchema, { ...base, name: '  Bob  ' }).data.name, 'Bob');
  });
  test('missing fields are reported by name', () => {
    const r = ok(registerSchema, {});
    assert.equal(r.success, false);
    assert.deepEqual(new Set(fieldsOf(r)), new Set(['name', 'email', 'password']));
  });
});

test.describe('loginSchema', () => {
  test('accepts any well-formed email (the backend-created admin is not @thapar.edu)', () => {
    assert.equal(ok(loginSchema, { email: 'owner@campuskart-admin.test', password: 'x' }).success, true);
  });
  test('rejects malformed email and empty password', () => {
    assert.equal(ok(loginSchema, { email: 'nope', password: 'x' }).success, false);
    assert.equal(ok(loginSchema, { email: 'a@b.co', password: '' }).success, false);
  });
});

test.describe('resetPasswordSchema / emailOnlySchema', () => {
  const token = 'f'.repeat(64);
  test('requires a 64-hex token and a strong password', () => {
    assert.equal(ok(resetPasswordSchema, { token, password: 'Passw0rd!' }).success, true);
    assert.equal(ok(resetPasswordSchema, { token: 'abc', password: 'Passw0rd!' }).success, false);
    assert.equal(ok(resetPasswordSchema, { token: 'G'.repeat(64), password: 'Passw0rd!' }).success, false);
    assert.equal(ok(resetPasswordSchema, { token, password: 'weak' }).success, false);
  });
  test('forgot-password only accepts @thapar.edu', () => {
    assert.equal(ok(emailOnlySchema, { email: 'a@thapar.edu' }).success, true);
    assert.equal(ok(emailOnlySchema, { email: 'a@gmail.com' }).success, false);
  });
});

test.describe('chat schemas', () => {
  test('startConversation needs a valid ObjectId and a 1-2000 char message', () => {
    assert.equal(ok(startConversationSchema, { productId: validId, message: 'Hi' }).success, true);
    assert.equal(ok(startConversationSchema, { productId: 'bad', message: 'Hi' }).success, false);
    assert.equal(ok(startConversationSchema, { productId: validId, message: '   ' }).success, false);
    assert.equal(ok(startConversationSchema, { productId: validId, message: 'x'.repeat(2001) }).success, false);
    assert.equal(ok(startConversationSchema, { productId: validId, message: 'x'.repeat(2000) }).success, true);
  });
  test('sendMessage trims and rejects empty', () => {
    assert.equal(ok(sendMessageSchema, { message: '  hello ' }).data.message, 'hello');
    assert.equal(ok(sendMessageSchema, { message: '' }).success, false);
    assert.equal(ok(sendMessageSchema, {}).success, false);
  });
});

test.describe('updateMeSchema', () => {
  test('only name/profileImage survive; email and role are stripped', () => {
    const r = ok(updateMeSchema, { name: 'New Name', email: 'x@y.z', role: 'ADMIN' });
    assert.equal(r.success, true);
    assert.deepEqual(Object.keys(r.data), ['name']);
  });
  test('needs at least one field, and profileImage must be a Cloudinary URL', () => {
    assert.equal(ok(updateMeSchema, {}).success, false);
    assert.equal(ok(updateMeSchema, { profileImage: 'https://evil.com/a.png' }).success, false);
    assert.equal(ok(updateMeSchema, { profileImage: 'https://res.cloudinary.com/demo/a.png' }).success, true);
    assert.equal(ok(updateMeSchema, { profileImage: '' }).success, true);
  });
});

test.describe('product schemas', () => {
  const product = { title: 'Casio FX-991EX', description: 'Barely used', category: 'Electronics', originalPrice: '1500', price: '900', age: '6', condition: 'Good', location: 'Hostel H' };
  test('multipart strings are coerced to numbers', () => {
    const r = ok(createProductSchema, product);
    assert.equal(r.success, true);
    assert.equal(r.data.price, 900);
    assert.equal(r.data.age, 6);
  });
  test('seller id and status in the body are stripped', () => {
    const r = ok(createProductSchema, { ...product, sellerId: validId, status: 'SOLD' });
    assert.equal('sellerId' in r.data, false);
    assert.equal('status' in r.data, false);
  });
  test('rejects bad category, condition, negative price, fractional age', () => {
    for (const bad of [{ category: 'Cars' }, { condition: 'Broken' }, { price: '-1' }, { age: '1.5' }, { age: '241' }, { title: 'ab' }]) {
      assert.equal(ok(createProductSchema, { ...product, ...bad }).success, false, JSON.stringify(bad));
    }
  });
  test('query: defaults, limit clamped to 50, min<=max price enforced', () => {
    const d = ok(productQuerySchema, {});
    assert.equal(d.data.page, 1);
    assert.equal(d.data.limit, 12);
    assert.equal(ok(productQuerySchema, { limit: '500' }).data.limit, 50);
    assert.equal(ok(productQuerySchema, { minPrice: '500', maxPrice: '100' }).success, false);
    assert.equal(ok(productQuerySchema, { page: '0' }).success, false);
    assert.equal(ok(productQuerySchema, { sort: 'cheapest' }).success, false);
  });
});

test.describe('AI schemas', () => {
  const body = { category: 'Electronics', originalPrice: 1500, age: 12, condition: 'Good' };
  test('price prediction accepts the minimum fields; original price must be > 0', () => {
    assert.equal(ok(pricePredictionSchema, body).success, true);
    assert.equal(ok(pricePredictionSchema, { ...body, originalPrice: 0 }).success, false);
    assert.equal(ok(pricePredictionSchema, { ...body, category: 'Spaceships' }).success, false);
    assert.equal(ok(pricePredictionSchema, { ...body, age: 999 }).success, false);
  });
  test('productId body must be an ObjectId', () => {
    assert.equal(ok(productIdBodySchema, { productId: validId }).success, true);
    assert.equal(ok(productIdBodySchema, { productId: '123' }).success, false);
    assert.equal(ok(productIdBodySchema, {}).success, false);
  });
});
