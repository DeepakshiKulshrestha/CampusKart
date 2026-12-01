// SYSTEM test: the whole stack as deployed, as real processes talking over real HTTP.
//
//   real MongoDB  <->  real Node backend  <->  real FastAPI ML service (APP_ENV=production, API-key protected)
//
//   TEST_MONGODB_URI=mongodb://127.0.0.1:27018/ck_system node --test tests/system.test.mjs
//
// It also starts a SECOND backend with the wrong ML key, which reproduces the production symptom
// "AI price prediction unavailable" and proves the rest of the marketplace keeps working while AI is down.
// Refuses to run against anything but a local database.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import mongoose from 'mongoose';

const MONGO = process.env.TEST_MONGODB_URI || '';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(MONGO)) {
  throw new Error('Set TEST_MONGODB_URI to a LOCAL mongodb:// URI (e.g. mongodb://127.0.0.1:27018/ck_system). Refusing to run.');
}

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mlDir = path.resolve(backendDir, '..', 'ml-service');
const ML_PORT = 8123;
const GOOD_PORT = 5056; // backend with the correct ML key
const BAD_PORT = 5057; //  backend with a mismatched ML key
const ML_KEY = 'system-test-ml-key-0123456789';
const PASSWORD = 'Sup3rSecret!';
const PYTHON = process.env.PYTHON || 'python';

const baseEnv = {
  ...process.env,
  MONGODB_URI: MONGO,
  NODE_ENV: 'production',
  JWT_SECRET: 'system-test-secret-system-test-secret',
  FRONTEND_URL: 'http://localhost:5173',
  AI_SERVICE_URL: `http://127.0.0.1:${ML_PORT}`,
  ADMIN_EMAIL: 'owner@campuskart-admin.test',
  ADMIN_PASSWORD: 'a-long-admin-passphrase-1',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
const logs = new Map();

function start(name, cmd, args, cwd, env) {
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  logs.set(name, '');
  p.stdout.on('data', (d) => logs.set(name, logs.get(name) + d));
  p.stderr.on('data', (d) => logs.set(name, logs.get(name) + d));
  procs.push(p);
  return p;
}

async function waitUp(url, name, ms) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error(`${name} did not start in time:\n${logs.get(name)}`);
    await sleep(300);
  }
}

let ip = 10;
const api = (port) => async (method, url, { body, token } = {}) => {
  const res = await fetch(`http://127.0.0.1:${port}/api${url}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': `10.1.0.${ip++}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
const good = api(GOOD_PORT);
const bad = api(BAD_PORT);

const user = {}; // filled in by the journey below
const LISTING = { category: 'Electronics', title: 'Casio fx-991EX calculator', brand: 'Casio', originalPrice: 1500, age: 12, condition: 'Good' };

before(async () => {
  await mongoose.connect(MONGO);
  await mongoose.connection.dropDatabase(); // the local test database only (URI checked above)

  const run = (script) => spawnSync(process.execPath, [`src/scripts/${script}`], { cwd: backendDir, env: { ...baseEnv, PORT: '0' }, encoding: 'utf8' });
  assert.equal(run('migrateAuth.js').status, 0, 'migrateAuth');
  assert.equal(run('createAdmin.js').status, 0, 'createAdmin');

  // ML service exactly as Render runs it: production mode, API key required
  start('ml', PYTHON, ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(ML_PORT)], mlDir, {
    ...process.env, APP_ENV: 'production', ML_API_KEY: ML_KEY, PYTHONIOENCODING: 'utf-8',
  });
  start('backend-good', process.execPath, ['src/index.js'], backendDir, { ...baseEnv, PORT: String(GOOD_PORT), ML_API_KEY: ML_KEY });
  start('backend-bad', process.execPath, ['src/index.js'], backendDir, { ...baseEnv, PORT: String(BAD_PORT), ML_API_KEY: 'a-different-key-entirely' });

  await Promise.all([
    waitUp(`http://127.0.0.1:${ML_PORT}/health`, 'ml', 180000), // first start may download the embedding model
    waitUp(`http://127.0.0.1:${GOOD_PORT}/api/health`, 'backend-good', 30000),
    waitUp(`http://127.0.0.1:${BAD_PORT}/api/health`, 'backend-bad', 30000),
  ]);
});

after(async () => {
  for (const p of procs) p.kill();
  await mongoose.disconnect();
});

// -------------------------------------------------------------------------------------------------
test('all three services are up and healthy', async () => {
  assert.equal((await fetch(`http://127.0.0.1:${ML_PORT}/health`)).status, 200);
  assert.equal((await good('GET', '/health')).data.status, 'ok');
});

test('the ML service refuses callers without the key (production guard)', async () => {
  const noKey = await fetch(`http://127.0.0.1:${ML_PORT}/predict-price`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(noKey.status, 401);
  const wrong = await fetch(`http://127.0.0.1:${ML_PORT}/model-metrics`, { headers: { 'x-ml-api-key': 'nope' } });
  assert.equal(wrong.status, 401);
  const right = await fetch(`http://127.0.0.1:${ML_PORT}/model-metrics`, { headers: { 'x-ml-api-key': ML_KEY } });
  assert.equal(right.status, 200);
});

test('journey 1: a student signs up, is logged in, and the session works', async () => {
  const r = await good('POST', '/auth/register', { body: { name: 'Sys Seller', email: 'sys.seller@thapar.edu', password: PASSWORD } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  user.seller = { token: r.data.token, id: r.data.user._id };
  const me = await good('GET', '/users/me', { token: user.seller.token });
  assert.equal(me.data.user.email, 'sys.seller@thapar.edu');
  assert.equal((await good('POST', '/auth/register', { body: { name: 'Sys Buyer', email: 'sys.buyer@thapar.edu', password: PASSWORD } })).status, 201);
  const login = await good('POST', '/auth/login', { body: { email: 'sys.buyer@thapar.edu', password: PASSWORD } });
  assert.equal(login.status, 200);
  user.buyer = { token: login.data.token, id: login.data.user._id };
});

test('journey 2: AI price suggestion works end to end (backend -> ML -> model -> backend)', async () => {
  assert.equal((await good('POST', '/ai/price-prediction', { body: LISTING })).status, 401, 'needs a login');
  const r = await good('POST', '/ai/price-prediction', { token: user.seller.token, body: LISTING });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.success, true);
  assert.ok(r.data.predictedPrice > 0 && r.data.predictedPrice <= LISTING.originalPrice, `predictedPrice ${r.data.predictedPrice}`);
  assert.ok(r.data.fairPriceRange.min < r.data.fairPriceRange.max);
  assert.equal(r.data.currency, 'INR');
  assert.ok(r.data.modelVersion);
  // the prediction was logged for analytics (non-blocking, so give it a moment)
  for (let i = 0; i < 30; i++) {
    if (await mongoose.connection.collection('ai_predictions').countDocuments({ endpoint: 'predict-price' })) break;
    await sleep(100);
  }
  assert.equal(await mongoose.connection.collection('ai_predictions').countDocuments({ endpoint: 'predict-price' }), 1);
});

test('journey 2b: invalid AI input is a 400 from the backend, never reaching the ML service', async () => {
  const r = await good('POST', '/ai/price-prediction', { token: user.seller.token, body: { ...LISTING, originalPrice: 0 } });
  assert.equal(r.status, 400);
  assert.equal((await good('POST', '/ai/price-prediction', { token: user.seller.token, body: { ...LISTING, category: 'Spaceships' } })).status, 400);
});

test('journey 3: a listed product is judged for price fairness (public endpoint)', async () => {
  const { insertedId } = await mongoose.connection.collection('products').insertOne({
    sellerId: new mongoose.Types.ObjectId(user.seller.id), ...LISTING, description: 'Barely used', price: 5000,
    images: ['https://res.cloudinary.com/demo/image/upload/sample.jpg'], location: 'Hostel H', status: 'AVAILABLE', suspicionScore: 0, createdAt: new Date(), updatedAt: new Date(),
  });
  user.productId = String(insertedId);
  const overpriced = await good('POST', '/ai/price-fairness', { body: { productId: user.productId } });
  assert.equal(overpriced.status, 200, JSON.stringify(overpriced.data));
  assert.equal(overpriced.data.label, 'OVERPRICED');
  assert.ok(overpriced.data.deviationPercent > 30);

  await mongoose.connection.collection('products').updateOne({ _id: insertedId }, { $set: { price: Math.round(overpriced.data.predictedPrice) } });
  assert.equal((await good('POST', '/ai/price-fairness', { body: { productId: user.productId } })).data.label, 'FAIR');
  await mongoose.connection.collection('products').updateOne({ _id: insertedId }, { $set: { price: Math.round(overpriced.data.predictedPrice * 0.5) } });
  assert.equal((await good('POST', '/ai/price-fairness', { body: { productId: user.productId } })).data.label, 'GOOD DEAL');

  assert.equal((await good('POST', '/ai/price-fairness', { body: { productId: 'a'.repeat(24) } })).status, 404);
  assert.equal((await good('POST', '/ai/price-fairness', { body: { productId: 'bad' } })).status, 400);
});

test('journey 4: guests browse, a buyer chats with the seller about the product', async () => {
  const list = await good('GET', '/products');
  assert.equal(list.status, 200);
  assert.ok(JSON.stringify(list.data).includes('Casio fx-991EX'), 'the listing is visible to guests');
  const start = await good('POST', '/conversations', { token: user.buyer.token, body: { productId: user.productId, message: 'Is this still available?' } });
  assert.ok([200, 201].includes(start.status), JSON.stringify(start.data));
  const convoId = start.data.conversation?._id || start.data.conversationId || start.data.data?._id;
  assert.ok(convoId, `conversation id missing in ${JSON.stringify(start.data).slice(0, 200)}`);
  const sellerView = await good('GET', '/conversations', { token: user.seller.token });
  assert.equal(sellerView.status, 200);
  assert.ok(JSON.stringify(sellerView.data).includes('Casio'), 'the seller sees the new conversation');
});

test('journey 5: authorization boundaries hold across the whole stack', async () => {
  assert.equal((await good('POST', '/ai/suspicion-score', { token: user.seller.token, body: { productId: user.productId } })).status, 403, 'students cannot run admin AI');
  assert.equal((await good('GET', '/admin/dashboard', { token: user.buyer.token })).status, 403);
  assert.equal((await good('GET', '/admin/dashboard')).status, 401);
});

test('journey 6: the admin runs the fraud check (backend -> ML /suspicion-score) and can read AI data', async () => {
  const login = await good('POST', '/auth/login', { body: { email: baseEnv.ADMIN_EMAIL, password: baseEnv.ADMIN_PASSWORD } });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  assert.equal(login.data.user.role, 'ADMIN');
  const r = await good('POST', '/ai/suspicion-score', { token: login.data.token, body: { productId: user.productId } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.score.suspicionScore >= 0 && r.data.score.suspicionScore <= 100);
  assert.equal((await good('GET', '/admin/dashboard', { token: login.data.token })).status, 200);
});

test('failure: with a mismatched ML key the AI endpoints answer 503 (the production symptom) ...', async () => {
  const login = await bad('POST', '/auth/login', { body: { email: 'sys.seller@thapar.edu', password: PASSWORD } });
  const r = await bad('POST', '/ai/price-prediction', { token: login.data.token, body: LISTING });
  assert.equal(r.status, 503);
  assert.equal(r.data.message, 'AI service unavailable');
  assert.equal((await bad('POST', '/ai/price-fairness', { body: { productId: user.productId } })).status, 503);
  assert.match(logs.get('backend-bad'), /\[ml\] \/predict-price returned 401/, 'the backend log pinpoints the key mismatch');
});

test('failure: ... but the rest of the marketplace is unaffected', async () => {
  assert.equal((await bad('GET', '/products')).status, 200);
  const login = await bad('POST', '/auth/login', { body: { email: 'sys.buyer@thapar.edu', password: PASSWORD } });
  assert.equal(login.status, 200);
  assert.equal((await bad('GET', '/conversations', { token: login.data.token })).status, 200);
});

test('failure: ML service down entirely => 503, backend stays up', async () => {
  const ml = procs[0];
  ml.kill();
  await sleep(1000);
  const r = await good('POST', '/ai/price-prediction', { token: user.seller.token, body: LISTING });
  assert.equal(r.status, 503);
  assert.match(logs.get('backend-good'), /\[ml\] \/predict-price unreachable/);
  assert.equal((await good('GET', '/health')).status, 200);
});
