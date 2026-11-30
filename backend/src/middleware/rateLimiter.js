import { rateLimit } from "express-rate-limit";

// NOTE: behind a proxy (Render), every request would appear to come from the proxy's IP and all users
// would share one limit. index.js sets app.set("trust proxy", 1) when NODE_ENV=production to fix that.

const WINDOW_MS = 15 * 60 * 1000;

const limiterOptions = {
  windowMs: WINDOW_MS,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many requests, please try again later." },
};

// All /api routes
const apiLimiter = rateLimit({ ...limiterOptions, limit: 300 });

// Login and register only: slows down password guessing and mass signups
const authLimiter = rateLimit({ ...limiterOptions, limit: 20 });

// Anything that sends an email or consumes an emailed link (forgot password, resend verification,
// verify, reset): stops inbox flooding and token guessing. Counted per IP.
const recoveryLimiter = rateLimit({
  ...limiterOptions,
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: { success: false, message: "Too many attempts. Please wait a while and try again." },
});

// Sending chat messages: each one can trigger an email, so cap bursts
const messageLimiter = rateLimit({
  ...limiterOptions,
  windowMs: 60 * 1000,
  limit: 30,
  message: { success: false, message: "You are sending messages too quickly. Please slow down." },
});

export { apiLimiter, authLimiter, recoveryLimiter, messageLimiter };
