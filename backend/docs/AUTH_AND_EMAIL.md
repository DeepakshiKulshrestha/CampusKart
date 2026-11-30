# Authentication, email and messaging: setup guide

This covers the guest-first marketplace, the @thapar.edu rule, email verification, password reset, and buyer/seller chat with email notifications.

## How it works

| Topic | Behaviour |
|---|---|
| Guests | Anyone can browse listings. Orders/interest, contacting a seller, messages, dashboards, listings and order history need an account; guests are sent to `/login` with "Please log in or create an account to continue." and returned to the action afterwards. |
| Domain rule | Students must use exactly `@thapar.edu` (normalised, no subdomains, no lookalikes). Enforced in `backend/src/utils/emailDomain.js` (signup, forgot/resend password, login, and on every authenticated request). The frontend repeats the check only for instant feedback. |
| Admin | Only created by a backend script (`npm run admin:create`). The admin is the single exception to the domain rule. `role` in a signup body is ignored. |
| Signup | Creates an **unverified** student, emails a verification link (24 h, single use) and a welcome email. No token is returned. |
| Login | Blocked until the email is verified. Wrong domain and unverified accounts are refused. |
| Password reset | `forgot-password` always answers the same text. Link is single use, valid 30 min; only a SHA-256 hash is stored. Success bumps the user's `tokenVersion`, which signs out every old session. |
| Logout | The token's `jti` is stored in `revokedtokens` until it would have expired, so a copied token stops working too. |
| Chat | `POST /api/conversations` (contact seller) opens or creates the one conversation for (listing, buyer) and sends the message. Only the two participants can read or write it (403 otherwise). Users cannot message themselves. Read/unread is tracked per message and per conversation. |
| Chat email | After a message is saved, the **other** person gets "New Message" (buyer to seller) or "New Reply" (seller to buyer). One `messagenotifications` row per message guarantees no duplicates; failures are stored and retried every 2 minutes (5 attempts). The message is never lost if email fails. |
| Realtime | Socket.IO on the same port, authenticated with the JWT, private room per user. Falls back to long-polling, and the chat screens also refresh every 20 s. |

## 1. Email (Resend)

1. Create an account at https://resend.com.
2. **Add and verify a sending domain** (Domains, then add the DNS records it shows). Until a domain is verified, Resend only delivers to your own account email, so students would receive nothing.
3. Create an API key (API Keys).
4. Set on the backend (Render dashboard or `backend/.env`; never commit it):

```
RESEND_API_KEY=re_...
EMAIL_FROM=Campus Cart <no-reply@your-verified-domain.com>
APP_URL=https://your-frontend.vercel.app      # optional: base URL used in email links (defaults to the first FRONTEND_URL)
```

If the key is missing, nothing is faked: signup still succeeds but says the verification email could not be sent, and chat notifications are stored as FAILED and retried.

## 2. Existing database (migration, non-destructive)

```
cd backend
npm run db:migrate-auth
```

Run it against the database you mean (`MONGODB_URI`). It adds `tokenVersion` / `isEmailVerified` where missing, marks admins verified, builds the indexes of the new collections (production has `autoIndex` off) and prints how many accounts are affected. It deletes nothing.

What changes for existing users:

- Students whose email is **not** `@thapar.edu` can no longer sign in (the script reports the count). The seeded demo accounts (`*@campuskart.edu`) fall in this group.
- `@thapar.edu` students are now "unverified" and must open a verification link. They request one with **Resend verification email** on the login page.

New collections: `emailtokens`, `revokedtokens`, `conversations`, `messages`, `messagenotifications`. Users gain `isEmailVerified` and `tokenVersion`.

## 3. Create the administrator

```powershell
$env:ADMIN_EMAIL = "owner@your-domain.com"
$env:ADMIN_PASSWORD = "a long passphrase of 12+ characters"
cd backend
npm run admin:create
```

Credentials are read from the environment of the machine running the script, never from code, never printed. Running it again for the same email resets the password and signs out the admin everywhere. To remove the old seeded admin, delete or restrict it in the database yourself.

## 4. Environment variables added

| Variable | Where | Purpose |
|---|---|---|
| `RESEND_API_KEY`, `EMAIL_FROM` | backend | sending email |
| `APP_URL` | backend, optional | link base inside emails |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | only when running `admin:create` | one-off, not a server setting |

The frontend needs nothing new: `VITE_API_URL` (already set) is also used to find the Socket.IO server.

## 5. Deployment notes

- **Render:** Socket.IO runs on the same web service and port; Render supports WebSockets. Free instances sleep, so live updates pause until the service wakes; the 20 s refresh covers it.
- **Redeploy order:** run `npm run db:migrate-auth` against production, create the admin, set the Resend variables, deploy the backend, then deploy the frontend.
- **Sessions:** tokens are Bearer JWTs kept in `localStorage` (the app is on a different origin from its API, so httpOnly cookies would need SameSite=None plus CSRF protection). They are verified against the revocation list and `tokenVersion` on every request. Moving to cookies is possible later.

## 6. Tests

```
docker run -d --rm --name ck-test-mongo -p 27018:27017 mongo:7
cd backend
$env:TEST_MONGODB_URI = "mongodb://127.0.0.1:27018/ck_test"
node --test src/utils/emailDomain.test.mjs tests/auth-chat.integration.test.mjs
docker stop ck-test-mongo
```

The integration test refuses to run unless the URI is a local `mongodb://` one. It starts the real server, a fake Resend endpoint and the real database, then walks the acceptance table (guest access, domain rejection, verification, reset token expiry and reuse, admin RBAC, buyer/seller emails, no email to the sender, IDOR, logout, sockets).
