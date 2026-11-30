// End-to-end test of the auth, email and chat features against a REAL server process and a REAL MongoDB.
//
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27018/ck_test node --test tests/auth-chat.integration.test.mjs
//
// It refuses to run against anything but a local database, so it can never touch the shared one.
// Emails are really sent by the app's own code, to a tiny fake Resend server this test runs, so the
// verification / reset links and the chat notifications can be read back and followed.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import mongoose from 'mongoose';

const MONGO = process.env.TEST_MONGODB_URI || '';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(MONGO)) {
  throw new Error('Set TEST_MONGODB_URI to a LOCAL mongodb:// URI (e.g. mongodb://127.0.0.1:27018/ck_test). Refusing to run.');
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5055;
const MAIL_PORT = 4011;
const BASE = `http://127.0.0.1:${PORT}/api`;
const env = {
  ...process.env,
  MONGODB_URI: MONGO,
  PORT: String(PORT),
  NODE_ENV: 'production', // trust proxy on (per-request client IPs), indexes built by the migration below
  JWT_SECRET: 'test-secret-test-secret-test-secret',
  FRONTEND_URL: 'http://localhost:5173',
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Campus Cart <test@example.com>',
  RESEND_API_URL: `http://127.0.0.1:${MAIL_PORT}/emails`,
  ADMIN_EMAIL: 'owner@campuskart-admin.test',
  ADMIN_PASSWORD: 'a-long-admin-passphrase-1',
};

// ---- fake Resend ----
const inbox = [];
const mailServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const m = JSON.parse(body);
    inbox.push({ to: m.to[0], subject: m.subject, text: m.text });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: `mail_${inbox.length}` }));
  });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, label, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await sleep(50);
  }
  throw new Error(`timed out waiting for ${label}`);
}
const mailsTo = (to, subject) => inbox.filter((m) => m.to === to && (!subject || m.subject === subject));
const tokenFrom = (mail) => mail.text.match(/token=([a-f0-9]{64})/)[1];

let ipCounter = 10;
async function call(method, url, { body, token, ip } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip || `10.0.0.${ipCounter++}`, // each call looks like a different client unless a test pins one
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

let server;
const users = {};
const PASSWORD = 'Passw0rdTest';

async function registerUser(name, email) {
  const r = await call('POST', '/auth/register', { body: { name, email, password: PASSWORD } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return { token: r.data.token, id: r.data.user._id, email };
}

before(async () => {
  await new Promise((r) => mailServer.listen(MAIL_PORT, '127.0.0.1', r));
  await mongoose.connect(MONGO);
  await mongoose.connection.dropDatabase(); // the test database only: the URI was checked to be local above
  const run = (script) => spawnSync(process.execPath, [`src/scripts/${script}`], { cwd: root, env, encoding: 'utf8' });
  const mig = run('migrateAuth.js');
  assert.equal(mig.status, 0, mig.stderr || mig.stdout);
  const adm = run('createAdmin.js');
  assert.equal(adm.status, 0, adm.stderr || adm.stdout);
  assert.ok(!adm.stdout.includes(env.ADMIN_PASSWORD) && !adm.stderr.includes(env.ADMIN_PASSWORD), 'admin password must never be printed');

  server = spawn(process.execPath, ['src/index.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  const end = Date.now() + 20000;
  for (;;) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) break;
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error(`server did not start:\n${log}`);
    await sleep(200);
  }
});

after(async () => {
  server?.kill();
  await mongoose.disconnect();
  mailServer.close();
});

// -------------------------------------------------------------------------------------------------
test('guests can browse the marketplace without logging in', async () => {
  assert.equal((await call('GET', '/products')).status, 200);
  assert.equal((await call('GET', '/conversations')).status, 401); // chat needs an account
  assert.equal((await call('POST', '/conversations', { body: {} })).status, 401);
  assert.equal((await call('GET', '/interests')).status, 401);
});

test('signup rejects non-@thapar.edu and malformed emails (server side)', async () => {
  for (const email of ['name@gmail.com', 'name@yahoo.com', 'student@thapar.ac.in', 'student@example.edu', 'a@cs.thapar.edu', 'a@thapar.edu.evil.com', 'a@notthapar.edu', 'not-an-email', '']) {
    const r = await call('POST', '/auth/register', { body: { name: 'Bad Mail', email, password: PASSWORD } });
    assert.equal(r.status, 400, `${email} should be rejected, got ${r.status}`);
  }
  assert.equal(inbox.length, 0, 'no email may be sent for rejected signups');
});

test('signup creates a STUDENT, logs them in at once, and sends the welcome mail', async () => {
  const email = 'ck.test.alice@thapar.edu';
  // role in the body must be ignored: public signup can never create an admin
  const r = await call('POST', '/auth/register', { body: { name: 'Alice Test', email: ' CK.Test.Alice@Thapar.EDU ', password: PASSWORD, role: 'ADMIN' } });
  assert.equal(r.status, 201);
  assert.ok(r.data.token, 'signup returns a session token');
  assert.equal(r.data.user.role, 'STUDENT');
  assert.equal(r.data.user.passwordHash, undefined);
  assert.equal((await call('GET', '/users/me', { token: r.data.token })).status, 200, 'the new session works immediately');
  const welcome = await waitFor(() => mailsTo(email, 'Welcome to Campus Cart – Registration Successful!')[0], 'welcome mail');
  assert.match(welcome.text, /ck\.test\.alice@thapar\.edu/);
  assert.match(welcome.text, /exclusively for the Thapar University community/);
  assert.equal(mailsTo(email, 'Verify your Campus Cart email').length, 0, 'no verification step any more');
  const doc = await mongoose.connection.collection('users').findOne({ email });
  assert.equal(doc.role, 'STUDENT');
  assert.notEqual(doc.passwordHash, PASSWORD);
  assert.equal((await call('POST', '/auth/register', { body: { name: 'Alice Again', email, password: PASSWORD } })).status, 409);
  users.alice = { token: r.data.token, id: r.data.user._id, email };
});

test('login works with the right password and fails with the wrong one', async () => {
  const email = 'ck.test.alice@thapar.edu';
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'wrong-password-1' } })).status, 401);
  const ok = await call('POST', '/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(ok.status, 200);
  assert.ok(ok.data.token);
  assert.equal(ok.data.user.passwordHash, undefined);
  users.alice.token = ok.data.token;
});

test('students cannot reach admin APIs or escalate their role; the backend-created admin can', async () => {
  const { token } = users.alice;
  assert.equal((await call('GET', '/admin/dashboard', { token })).status, 403);
  assert.equal((await call('GET', '/admin/users', { token })).status, 403);
  await call('PUT', '/users/me', { token, body: { role: 'ADMIN', name: 'Alice Test' } });
  assert.equal((await call('GET', '/users/me', { token })).data.user.role, 'STUDENT');
  assert.equal((await call('GET', '/admin/dashboard')).status, 401);

  const admin = await call('POST', '/auth/login', { body: { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD } });
  assert.equal(admin.status, 200, 'the admin (created by script) is the only non-thapar account allowed in');
  assert.equal(admin.data.user.role, 'ADMIN');
  assert.equal((await call('GET', '/admin/users', { token: admin.data.token })).status, 200);
});

test('existing non-@thapar.edu students can no longer authenticate', async () => {
  const bcrypt = (await import('bcrypt')).default;
  await mongoose.connection.collection('users').insertOne({
    name: 'Legacy Student', email: 'legacy@campuskart.edu', role: 'STUDENT', isRestricted: false, isEmailVerified: true, tokenVersion: 0,
    passwordHash: await bcrypt.hash(PASSWORD, 4), createdAt: new Date(), updatedAt: new Date(),
  });
  const r = await call('POST', '/auth/login', { body: { email: 'legacy@campuskart.edu', password: PASSWORD } });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, 'DOMAIN_NOT_ALLOWED');
});

test('forgot password: same reply for known and unknown emails, mail only for real accounts', async () => {
  const known = await call('POST', '/auth/forgot-password', { body: { email: users.alice.email } });
  const unknown = await call('POST', '/auth/forgot-password', { body: { email: 'ck.test.nobody@thapar.edu' } });
  assert.equal(known.status, 200);
  assert.equal(unknown.status, 200);
  assert.deepEqual(known.data, unknown.data, 'responses must not reveal whether an account exists');
  assert.equal((await call('POST', '/auth/forgot-password', { body: { email: 'someone@gmail.com' } })).status, 400);
  await waitFor(() => mailsTo(users.alice.email, 'Reset your Campus Cart password')[0], 'reset mail');
  await sleep(300);
  assert.equal(mailsTo('ck.test.nobody@thapar.edu').length, 0, 'unknown address must receive nothing');
});

test('reset password: weak/expired/reused tokens fail; success signs out old sessions and stores only a hash', async () => {
  const mail = mailsTo(users.alice.email, 'Reset your Campus Cart password')[0];
  const token = tokenFrom(mail);
  assert.equal(await mongoose.connection.collection('emailtokens').countDocuments({ tokenHash: token }), 0, 'raw token must not be stored');

  assert.equal((await call('POST', '/auth/reset-password', { body: { token, password: 'short' } })).status, 400);
  assert.equal((await call('POST', '/auth/reset-password', { body: { token, password: 'alllettersnonumber' } })).status, 400);

  // expire it, then it must be rejected
  await mongoose.connection.collection('emailtokens').updateMany({ type: 'PASSWORD_RESET', usedAt: null }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await call('POST', '/auth/reset-password', { body: { token, password: 'NewPassw0rd1' } })).status, 400, 'expired token');

  // a fresh request works once
  await call('POST', '/auth/forgot-password', { body: { email: users.alice.email } });
  const second = await waitFor(() => mailsTo(users.alice.email, 'Reset your Campus Cart password')[1], 'second reset mail');
  const fresh = tokenFrom(second);
  assert.equal((await call('POST', '/auth/reset-password', { body: { token: fresh, password: 'NewPassw0rd1' } })).status, 200);
  assert.equal((await call('POST', '/auth/reset-password', { body: { token: fresh, password: 'AnotherPassw0rd2' } })).status, 400, 'reused token');

  assert.equal((await call('GET', '/users/me', { token: users.alice.token })).status, 401, 'old session must be invalidated');
  assert.equal((await call('POST', '/auth/login', { body: { email: users.alice.email, password: PASSWORD } })).status, 401, 'old password');
  const login = await call('POST', '/auth/login', { body: { email: users.alice.email, password: 'NewPassw0rd1' } });
  assert.equal(login.status, 200);
  users.alice.token = login.data.token;
});

test('logout revokes the token on the server', async () => {
  const { token } = users.alice;
  assert.equal((await call('GET', '/users/me', { token })).status, 200);
  assert.equal((await call('POST', '/auth/logout', { token })).status, 200);
  assert.equal((await call('GET', '/users/me', { token })).status, 401);
  const again = await call('POST', '/auth/login', { body: { email: users.alice.email, password: 'NewPassw0rd1' } });
  users.alice.token = again.data.token;
});

test('rate limiting on recovery endpoints', async () => {
  const ip = '10.9.9.9';
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await call('POST', '/auth/forgot-password', { body: { email: 'ck.test.nobody@thapar.edu' }, ip })).status);
  assert.ok(codes.includes(429), `expected a 429 in ${codes.join(',')}`);
});

// ---------------------------------------------------------------------------------------------------- chat
let productId;
let conversationId;

test('chat setup: a seller (Bob), a buyer (Alice) and a listing', async () => {
  users.bob = await registerUser('Bob Seller', 'ck.test.bob@thapar.edu');
  users.carol = await registerUser('Carol Outsider', 'ck.test.carol@thapar.edu');
  const _id = new mongoose.Types.ObjectId();
  await mongoose.connection.collection('products').insertOne({
    _id, sellerId: new mongoose.Types.ObjectId(users.bob.id), title: 'TEST Study Chair', description: 'A chair', category: 'Furniture', brand: 'Generic',
    originalPrice: 2000, price: 900, age: 12, condition: 'Good', images: ['https://res.cloudinary.com/demo/image/upload/chair.jpg'],
    location: 'Hostel J', status: 'AVAILABLE', suspicionScore: 0, createdAt: new Date(), updatedAt: new Date(),
  });
  productId = String(_id);
});

test('buyer contacts seller: conversation created, message saved, ONLY the seller is emailed', async () => {
  const r = await call('POST', '/conversations', { token: users.alice.token, body: { productId, message: 'Is the chair still available?' } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.created, true);
  conversationId = r.data.conversationId;

  const mail = await waitFor(() => mailsTo(users.bob.email, 'New Message – Campus Cart')[0], 'seller notification');
  assert.match(mail.text, /Hello Bob Seller/);
  assert.match(mail.text, /TEST Study Chair/);
  assert.match(mail.text, /Message preview: Is the chair still available\?/);
  await sleep(300);
  assert.equal(mailsTo(users.alice.email, 'New Message – Campus Cart').length, 0, 'the sender must not be notified');
  assert.equal(mailsTo(users.alice.email, 'New Reply – Campus Cart').length, 0);

  const saved = await mongoose.connection.collection('messages').find({ conversationId: new mongoose.Types.ObjectId(conversationId) }).toArray();
  assert.equal(saved.length, 1);
  assert.equal(String(saved[0].senderId), users.alice.id);
});

test('a second message reuses the conversation (no duplicate) and notifies the seller again, once', async () => {
  const r = await call('POST', '/conversations', { token: users.alice.token, body: { productId, message: 'Can I see it tomorrow?' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.created, false);
  assert.equal(r.data.conversationId, conversationId);
  assert.equal(await mongoose.connection.collection('conversations').countDocuments({}), 1);
  await waitFor(() => mailsTo(users.bob.email, 'New Message – Campus Cart').length === 2, 'second seller notification');
  await sleep(500);
  assert.equal(mailsTo(users.bob.email, 'New Message – Campus Cart').length, 2, 'exactly one email per message');
  assert.equal(await mongoose.connection.collection('messagenotifications').countDocuments({ status: 'SENT' }), 2);
});

test('seller replies: ONLY the buyer is emailed; unread counters and read receipts work', async () => {
  assert.equal((await call('GET', '/conversations/unread-count', { token: users.bob.token })).data.unread, 2);
  assert.equal((await call('GET', '/conversations/unread-count', { token: users.alice.token })).data.unread, 0);

  const reply = await call('POST', `/conversations/${conversationId}/messages`, { token: users.bob.token, body: { message: 'Yes, come by at 5.' } });
  assert.equal(reply.status, 201);
  const mail = await waitFor(() => mailsTo(users.alice.email, 'New Reply – Campus Cart')[0], 'buyer notification');
  assert.match(mail.text, /Bob Seller has replied to your conversation regarding TEST Study Chair/);
  await sleep(300);
  assert.equal(mailsTo(users.bob.email, 'New Reply – Campus Cart').length, 0, 'the replying seller must not be notified');
  assert.equal(mailsTo(users.bob.email, 'New Message – Campus Cart').length, 2);

  assert.equal((await call('GET', '/conversations/unread-count', { token: users.alice.token })).data.unread, 1);
  const thread = await call('GET', `/conversations/${conversationId}/messages`, { token: users.bob.token });
  assert.equal(thread.data.messages.length, 3);
  assert.equal(thread.data.conversation.youAre, 'seller');
  assert.equal(thread.data.conversation.otherUser.name, 'Alice Test');

  assert.equal((await call('PATCH', `/conversations/${conversationId}/read`, { token: users.bob.token })).status, 200);
  assert.equal((await call('GET', '/conversations/unread-count', { token: users.bob.token })).data.unread, 0);
  const after = await call('GET', `/conversations/${conversationId}/messages`, { token: users.alice.token });
  assert.equal(after.data.messages.filter((m) => m.senderId === users.alice.id).every((m) => m.isRead), true);
});

test('IDOR: an outsider cannot read, write or mark-read someone else\'s conversation', async () => {
  const t = users.carol.token;
  assert.equal((await call('GET', `/conversations/${conversationId}/messages`, { token: t })).status, 403);
  assert.equal((await call('POST', `/conversations/${conversationId}/messages`, { token: t, body: { message: 'hi' } })).status, 403);
  assert.equal((await call('PATCH', `/conversations/${conversationId}/read`, { token: t })).status, 403);
  assert.equal((await call('GET', '/conversations', { token: t })).data.conversations.length, 0, 'list only shows own conversations');
  assert.equal((await call('GET', '/conversations/not-an-id/messages', { token: t })).status, 400);
  assert.equal((await call('GET', `/conversations/${conversationId}/messages`)).status, 401);
});

test('validation: no self-messaging, no empty/oversized messages, unknown or removed listings', async () => {
  const self = await call('POST', '/conversations', { token: users.bob.token, body: { productId, message: 'talking to myself' } });
  assert.equal(self.status, 400);
  assert.equal((await call('POST', '/conversations', { token: users.alice.token, body: { productId, message: '   ' } })).status, 400);
  assert.equal((await call('POST', `/conversations/${conversationId}/messages`, { token: users.alice.token, body: { message: 'x'.repeat(2001) } })).status, 400);
  assert.equal((await call('POST', '/conversations', { token: users.alice.token, body: { productId: String(new mongoose.Types.ObjectId()), message: 'hello' } })).status, 404);
  const before = mailsTo(users.bob.email).length;
  await sleep(300);
  assert.equal(mailsTo(users.bob.email).length, before, 'rejected messages must not trigger emails');
});

test('a failed email is recorded for retry and never loses the message', async () => {
  mailServer.close(); // simulate the mail provider being down
  mailServer.closeAllConnections(); // including pooled keep-alive connections
  await sleep(100);
  const r = await call('POST', `/conversations/${conversationId}/messages`, { token: users.alice.token, body: { message: 'Still there? (mail is down)' } });
  assert.equal(r.status, 201, 'the message itself must still be saved');
  let rec;
  for (let i = 0; i < 60 && !rec; i++) {
    rec = await mongoose.connection.collection('messagenotifications').findOne({ status: 'FAILED' });
    if (!rec) await sleep(100);
  }
  assert.ok(rec, 'a FAILED notification row must exist for the retry job');
  assert.equal(rec.attempts, 1);
  assert.ok(rec.lastError.length > 0);
  assert.equal((await call('GET', `/conversations/${conversationId}/messages`, { token: users.bob.token })).data.messages.length, 4);
});

test('realtime: socket needs a valid token, and the recipient receives message:new', async () => {
  const require = createRequire(path.resolve(root, '../frontend/package.json'));
  const { io } = require('socket.io-client');
  const url = `http://127.0.0.1:${PORT}`;

  const anon = io(url, { transports: ['websocket'], reconnection: false });
  await new Promise((resolve, reject) => {
    anon.on('connect', () => reject(new Error('socket without a token must be refused')));
    anon.on('connect_error', (e) => (e.message === 'unauthorized' ? resolve() : reject(e)));
  });
  anon.close();

  const bobSocket = io(url, { auth: { token: users.bob.token }, transports: ['websocket'], reconnection: false });
  await new Promise((resolve, reject) => {
    bobSocket.on('connect', resolve);
    bobSocket.on('connect_error', reject);
  });
  const got = new Promise((resolve) => bobSocket.on('message:new', resolve));
  await call('POST', `/conversations/${conversationId}/messages`, { token: users.alice.token, body: { message: 'live message' } });
  const evt = await Promise.race([got, sleep(5000).then(() => null)]);
  bobSocket.close();
  assert.ok(evt, 'seller should receive the message live');
  assert.equal(evt.conversationId, conversationId);
  assert.equal(evt.message.body, 'live message');
});
