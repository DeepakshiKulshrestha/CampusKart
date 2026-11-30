import User from '../models/User.model.js';
import RevokedToken from '../models/RevokedToken.model.js';
import { verifyToken } from '../utils/jwt.js';
import { isThaparEmail } from '../utils/emailDomain.js';

// Turns a JWT into a user, or explains why not. Shared by protect, optionalAuth and the socket handshake.
// Rules on every request, not just at login: revoked (logged out), outdated (password reset),
// account gone/restricted, and, for students, an @thapar.edu address.
async function authenticateToken(token) {
  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    return { status: 401, message: 'Not authenticated: invalid or expired token' };
  }

  if (payload.jti && (await RevokedToken.exists({ jti: payload.jti }))) {
    return { status: 401, message: 'Not authenticated: you have been logged out' };
  }

  const user = await User.findById(payload.id);
  if (!user) return { status: 401, message: 'Not authenticated: user no longer exists' };
  if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
    return { status: 401, message: 'Not authenticated: please log in again' };
  }
  if (user.isRestricted) return { status: 403, message: 'Your account has been restricted' };
  if (user.role !== 'ADMIN') {
    if (!isThaparEmail(user.email)) return { status: 403, message: 'Only @thapar.edu accounts can use Campus Cart' };
  }
  return { user, payload };
}

// Requires "Authorization: Bearer <token>". Loads the user from MongoDB and attaches it to req.user.
async function protect(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ success: false, message: 'Not authenticated: missing token' });
  }

  try {
    const result = await authenticateToken(token);
    if (!result.user) {
      return res.status(result.status).json({ success: false, ...(result.code && { code: result.code }), message: result.message });
    }
    req.user = result.user;
    req.tokenPayload = result.payload;
    next();
  } catch (err) {
    next(err);
  }
}

// For public routes that behave the same for everyone but want to know who is asking (e.g. search logs).
// A valid token sets req.user; a missing or bad token is simply ignored.
async function optionalAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Bearer' && token) {
    try {
      const result = await authenticateToken(token);
      if (result.user) req.user = result.user;
    } catch {
      // ignore: the route is public
    }
  }
  next();
}

// Role guard. Must run after protect, e.g. router.get('/x', protect, authorize('ADMIN'), handler)
function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Not authenticated' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to perform this action' });
    }
    next();
  };
}

export { protect, optionalAuth, authorize, authenticateToken };
