// UNIT: backend -> ML client, against a tiny fake ML server. Proves the failure mapping the app relies on:
// anything wrong with the AI service becomes "503 AI service unavailable", never a crash or a hang.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { callMl, toPriceFeatures, mlBaseUrl } from '../../src/services/mlClient.js';

let server;
let port;
let seen;
let behaviour;

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen = { method: req.method, url: req.url, key: req.headers['x-ml-api-key'], body: body ? JSON.parse(body) : null };
      behaviour(req, res);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${port}///`; // trailing slashes must be tolerated
  process.env.ML_API_KEY = 'secret-key';
});
after(() => server.close());

const reply = (status, json) => (req, res) => {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(json));
};
// callMl logs a warning on every failure; keep the test output clean
const quiet = async (fn) => {
  const w = console.warn;
  console.warn = () => {};
  try {
    return await fn();
  } finally {
    console.warn = w;
  }
};
const unavailable = (e) => e.status === 503 && e.message === 'AI service unavailable';

test('base url has trailing slashes stripped and defaults to localhost:8000', () => {
  assert.equal(mlBaseUrl(), `http://127.0.0.1:${port}`);
  const saved = process.env.AI_SERVICE_URL;
  delete process.env.AI_SERVICE_URL;
  assert.equal(mlBaseUrl(), 'http://localhost:8000');
  process.env.AI_SERVICE_URL = saved;
});

test('POST sends JSON and the x-ml-api-key header, returns parsed data', async () => {
  behaviour = reply(200, { predictedPrice: 700 });
  const out = await callMl('/predict-price', { category: 'Books' });
  assert.deepEqual(out, { predictedPrice: 700 });
  assert.equal(seen.method, 'POST');
  assert.equal(seen.url, '/predict-price');
  assert.equal(seen.key, 'secret-key');
  assert.deepEqual(seen.body, { category: 'Books' });
});

test('no body means GET', async () => {
  behaviour = reply(200, { ok: 1 });
  await callMl('/model-metrics');
  assert.equal(seen.method, 'GET');
});

test('no ML_API_KEY configured means the header is omitted', async () => {
  const saved = process.env.ML_API_KEY;
  delete process.env.ML_API_KEY;
  behaviour = reply(200, {});
  await callMl('/health');
  assert.equal(seen.key, undefined);
  process.env.ML_API_KEY = saved;
});

test('401 (key mismatch) becomes 503 AI service unavailable', async () => {
  behaviour = reply(401, { detail: 'Unauthorized' });
  await quiet(() => assert.rejects(callMl('/predict-price', {}), unavailable));
});

test('5xx from ML becomes 503', async () => {
  behaviour = reply(500, { detail: 'boom' });
  await quiet(() => assert.rejects(callMl('/predict-price', {}), unavailable));
  behaviour = reply(503, { detail: 'model missing' });
  await quiet(() => assert.rejects(callMl('/predict-price', {}), unavailable));
});

test('other 4xx becomes 502 (a contract mismatch, distinguishable from "down")', async () => {
  behaviour = reply(422, { detail: [{ msg: 'bad' }] });
  await quiet(() => assert.rejects(callMl('/predict-price', {}), (e) => e.status === 502));
});

test('a non-JSON error body still maps cleanly', async () => {
  behaviour = (req, res) => {
    res.statusCode = 502;
    res.end('<html>bad gateway</html>');
  };
  await quiet(() => assert.rejects(callMl('/x', {}), unavailable));
});

test('a hung ML service times out as 503 instead of hanging the request', async () => {
  behaviour = () => {}; // never answers
  const t0 = Date.now();
  await quiet(() => assert.rejects(callMl('/predict-price', {}, { timeoutMs: 150 }), unavailable));
  assert.ok(Date.now() - t0 < 2000);
});

test('an unreachable ML service becomes 503', async () => {
  const saved = process.env.AI_SERVICE_URL;
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:1';
  await quiet(() => assert.rejects(callMl('/predict-price', {}), unavailable));
  process.env.AI_SERVICE_URL = saved;
});

test.describe('toPriceFeatures', () => {
  test('maps marketplace fields; title becomes itemType; Generic brand becomes Unknown', () => {
    const f = toPriceFeatures({ title: '  Casio FX-991EX ', category: 'Electronics', brand: 'Generic', originalPrice: '1500', age: '12', condition: 'Good' });
    assert.deepEqual(f, { category: 'Electronics', brand: 'Unknown', originalPrice: 1500, age: 12, condition: 'Good', itemType: 'Casio FX-991EX' });
  });
  test('keeps a real brand, omits itemType without a title, caps the title at 100', () => {
    assert.equal(toPriceFeatures({ category: 'Books', brand: 'Wiley', originalPrice: 1, age: 0, condition: 'New' }).brand, 'Wiley');
    assert.equal('itemType' in toPriceFeatures({ category: 'Books', originalPrice: 1, age: 0, condition: 'New' }), false);
    assert.equal(toPriceFeatures({ title: 'x'.repeat(300), category: 'Books', originalPrice: 1, age: 0, condition: 'New' }).itemType.length, 100);
  });
});
