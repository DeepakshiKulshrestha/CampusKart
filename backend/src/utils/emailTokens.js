import crypto from 'node:crypto';
import EmailToken from '../models/EmailToken.model.js';

const TTL_MS = {
  EMAIL_VERIFICATION: 24 * 60 * 60 * 1000, // 24 hours
  PASSWORD_RESET: 30 * 60 * 1000, // 30 minutes
};

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Creates a fresh single-use token and returns the raw value (only ever sent by email, never stored).
// Older unused tokens of the same type for this user are cancelled, so only the newest link works.
async function issueToken(userId, type) {
  await EmailToken.updateMany({ userId, type, usedAt: null }, { $set: { usedAt: new Date() } });
  const token = crypto.randomBytes(32).toString('hex'); // 256 bits from the OS CSPRNG
  await EmailToken.create({ userId, type, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TTL_MS[type]) });
  return token;
}

// Marks the token used and returns its userId, or null when it is unknown, expired or already used.
// findOneAndUpdate is atomic, so two clicks at the same moment cannot both succeed.
async function consumeToken(token, type) {
  const doc = await EmailToken.findOneAndUpdate(
    { tokenHash: hashToken(token), type, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } }
  );
  return doc ? doc.userId : null;
}

export { issueToken, consumeToken };
