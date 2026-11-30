import bcrypt from 'bcrypt';
import User from '../models/User.model.js';
import RevokedToken from '../models/RevokedToken.model.js';
import { generateToken, verifyToken } from '../utils/jwt.js';
import {
  registerSchema,
  loginSchema,
  resetPasswordSchema,
  emailOnlySchema,
  updateMeSchema,
  validationError,
} from '../utils/validation.js';
import { isThaparEmail } from '../utils/emailDomain.js';
import { issueToken, consumeToken } from '../utils/emailTokens.js';
import { sendWelcomeEmail, sendPasswordResetEmail } from '../services/email.service.js';

const SALT_ROUNDS = 10;
// Compared against when the email is unknown, so login takes the same time either way
const DUMMY_HASH = bcrypt.hashSync('campuskart-dummy-password', SALT_ROUNDS);

const INVALID_LINK = 'This link is invalid or has expired. Please request a new one.';
// Identical answer whether or not the address has an account, so the form can't be used to find out who is registered
const RECOVERY_REPLY = 'If an account exists for that email, we have sent instructions to it.';

// POST /api/auth/register
// Creates a student account (always STUDENT, always @thapar.edu) and logs them straight in.
// The welcome email is sent in the background: a mail problem never blocks signup.
async function register(req, res, next) {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);
  const { name, email, password } = parsed.data; // role is never read from the request

  try {
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await User.create({ name, email, passwordHash, role: 'STUDENT', isEmailVerified: true });
    sendWelcomeEmail(user); // not awaited on purpose; sendEmail never throws
    const token = generateToken(user._id, user.role, user.tokenVersion);
    return res.status(201).json({ success: true, token, user }); // toJSON strips passwordHash
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists' });
    }
    next(err);
  }
}

// POST /api/auth/login
async function login(req, res, next) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);
  const { email, password } = parsed.data;

  try {
    const user = await User.findOne({ email }).select('+passwordHash');
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

    // Same message for unknown email and wrong password, so emails can't be enumerated
    if (!user || !ok) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }
    // Only students are bound to @thapar.edu; the backend-created admin is the one exception.
    // Checked after the password, so this message can't be used to probe which addresses exist.
    if (user.role !== 'ADMIN' && !isThaparEmail(user.email)) {
      return res.status(403).json({ success: false, code: 'DOMAIN_NOT_ALLOWED', message: 'Only @thapar.edu accounts can sign in to Campus Cart' });
    }
    if (user.isRestricted) {
      return res.status(403).json({ success: false, message: 'Your account has been restricted' });
    }

    const token = generateToken(user._id, user.role, user.tokenVersion);
    return res.json({ success: true, token, user });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/forgot-password  { email }
async function forgotPassword(req, res, next) {
  const parsed = emailOnlySchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);

  try {
    const user = await User.findOne({ email: parsed.data.email });
    // Reply is identical whether or not we send anything
    if (user && user.role !== 'ADMIN' && !user.isRestricted) {
      const token = await issueToken(user._id, 'PASSWORD_RESET');
      await sendPasswordResetEmail(user, token);
    }
    return res.json({ success: true, message: RECOVERY_REPLY });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/reset-password  { token, password }
async function resetPassword(req, res, next) {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    const tokenIssue = parsed.error.issues.some((i) => i.path[0] === 'token');
    return tokenIssue ? res.status(400).json({ success: false, message: INVALID_LINK }) : validationError(res, parsed.error);
  }

  try {
    const userId = await consumeToken(parsed.data.token, 'PASSWORD_RESET');
    if (!userId) return res.status(400).json({ success: false, message: INVALID_LINK });

    const passwordHash = await bcrypt.hash(parsed.data.password, SALT_ROUNDS);
    // tokenVersion + 1 signs the user out everywhere; opening the emailed link also proves they own the mailbox
    await User.updateOne({ _id: userId }, { $set: { passwordHash, isEmailVerified: true }, $inc: { tokenVersion: 1 } });
    return res.json({ success: true, message: 'Password updated. Please log in with your new password.' });
  } catch (err) {
    next(err);
  }
}

// POST /api/auth/logout
// Revokes this token's id until it would have expired anyway, so a stolen copy stops working too.
async function logout(req, res) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Bearer' && token) {
    try {
      const { jti, exp } = verifyToken(token);
      if (jti) {
        await RevokedToken.updateOne({ jti }, { $setOnInsert: { jti, expiresAt: new Date(exp * 1000) } }, { upsert: true });
      }
    } catch {
      // already invalid or expired: nothing to revoke
    }
  }
  return res.json({ success: true, message: 'Logged out' });
}

// GET /api/users/me (protected)
function getMe(req, res) {
  return res.json({ success: true, user: req.user });
}

// PUT /api/users/me (protected) — name and profileImage only
async function updateMe(req, res, next) {
  const parsed = updateMeSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);

  try {
    req.user.set(parsed.data);
    await req.user.save();
    return res.json({ success: true, user: req.user });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: err.message });
    }
    next(err);
  }
}

export { register, login, forgotPassword, resetPassword, logout, getMe, updateMe };
