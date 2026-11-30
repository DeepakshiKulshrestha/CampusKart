import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const ALGORITHM = 'HS256';

function getSecret() {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set');
  return process.env.JWT_SECRET;
}

// Signs a token carrying the user id, role, a unique id (jti, so logout can revoke it) and the user's
// tokenVersion (bumped on password reset, so older tokens stop working). Expiry comes from JWT_EXPIRES_IN.
function generateToken(userId, role, tokenVersion = 0) {
  return jwt.sign({ id: String(userId), role, tv: tokenVersion }, getSecret(), {
    algorithm: ALGORITHM,
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    jwtid: crypto.randomUUID(),
  });
}

// Returns the decoded payload { id, role, tv, jti, iat, exp }. Throws if the token is invalid or expired.
function verifyToken(token) {
  return jwt.verify(token, getSecret(), { algorithms: [ALGORITHM] });
}

export { generateToken, verifyToken };
