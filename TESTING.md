# Testing Campus Cart

Four levels, from fastest to most realistic. Nothing here touches your Atlas database: tests that need MongoDB refuse to run unless the URI is a **local** one.

| Level | What it proves | Where | Needs |
|---|---|---|---|
| **Unit** | One function or schema in isolation | `backend/tests/unit`, `backend/src/utils/*.test.mjs`, `frontend/tests`, `ml-service/tests/test_unit_models.py` | Node / Python only |
| **Functional** | One feature through its public interface (HTTP) | `ml-service/tests/test_api_functional.py` (every ML endpoint, validation, production key guard) | Python only |
| **Integration** | Backend + real MongoDB + email + sockets working together | `backend/tests/auth-chat.integration.test.mjs` | local MongoDB |
| **System** | The deployed topology: backend + ML service (production mode, API key) + MongoDB, a full user journey, and failure modes | `backend/tests/system.test.mjs` | local MongoDB + Python deps |

## Run everything

```bash
# 1. Unit tests (seconds, no services)
cd backend  && npm test                     # validation, JWT, ML client, email-domain rule
cd frontend && npm test                     # form validation helpers (and parity with the backend rule)
cd ml-service && python -m pytest tests -q  # models + every API endpoint (unit + functional)

# 2. Integration + system tests need a throwaway local MongoDB
docker run -d --rm --name ck-test-mongo -p 127.0.0.1:27018:27017 mongo:7

cd backend
TEST_MONGODB_URI=mongodb://127.0.0.1:27018/ck_test   npm run test:integration
TEST_MONGODB_URI=mongodb://127.0.0.1:27018/ck_system npm run test:system   # starts the real ML service too (first run can take a minute)

docker stop ck-test-mongo
```

PowerShell: set the variable first, e.g. `$env:TEST_MONGODB_URI="mongodb://127.0.0.1:27018/ck_test"; npm run test:integration`.

Both database tests **drop the database named in the URI** before they start, which is why they only accept `localhost` / `127.0.0.1`.

## What each level covers

- **Backend unit** (42 tests): registration/login/reset/chat/product/AI request schemas (domain rule, password rules, role stripping, coercion, limits); JWT (claims, unique `jti`, expiry, tampering, `alg=none`, wrong algorithm, missing secret); the ML client's failure mapping (401 / 5xx / timeout / unreachable → `503 AI service unavailable`, other 4xx → `502`).
- **Frontend unit** (8): the `@thapar.edu` rule and password rule, plus a parity check against the backend's implementation so the two can never drift apart.
- **ML unit + functional** (78): category normalisation; price model sanity (range, monotonic in age/condition, never above original); fraud model (honest new sellers are LOW, scams are HIGH, account age is ignored); every endpoint's happy path, validation (422), `/price-fairness` labels, and the production API-key guard (`401` without/with a wrong key, `200` with the right one, refuses to boot with no key).
- **Integration** (18): guest access, signup/login/logout, role escalation attempts, password reset (expiry, reuse, hashed storage), rate limits, chat (conversation reuse, one email per message, unread/read, IDOR), email retry, real-time sockets.
- **System** (12): both services up; ML key guard; sign up → log in → AI price suggestion (backend → ML → model → back, logged in `ai_predictions`) → price-fairness labels → buyer chats with seller → authorization boundaries → admin fraud check; and failure modes: **mismatched `ML_API_KEY` → 503 while the rest of the marketplace keeps working**, and ML service down → 503 with the backend staying up.

## Known quirks found while writing these tests

- ML service: sending `NaN` / `Infinity` as a number is refused, but FastAPI fails while echoing the bad value in its 422 body, so the caller gets **500 instead of 422**. Harmless (the input never reaches the model); the test asserts it is never accepted.

## Not covered (yet)

- Browser/UI end-to-end tests (Playwright/Cypress) and React component tests need extra dev dependencies; add them if you want click-through coverage.
- Cloudinary uploads and real Resend delivery are faked or skipped; the system test inserts the listing directly in the database.
