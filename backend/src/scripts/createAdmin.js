// Creates (or resets) the one administrator account. Backend-only: there is no signup route for admins.
//
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a long passphrase' npm run admin:create
//   (PowerShell:  $env:ADMIN_EMAIL="..."; $env:ADMIN_PASSWORD="..."; npm run admin:create)
//
// Credentials come from the environment of the machine running this script, never from source code or the
// frontend, and the password is never printed. Run it against the database you intend (MONGODB_URI).
import 'dotenv/config';
import bcrypt from 'bcrypt';
import { connectDB, disconnectDB } from '../config/db.js';
import User from '../models/User.model.js';
import { normalizeEmail } from '../utils/emailDomain.js';

const email = normalizeEmail(process.env.ADMIN_EMAIL);
const password = process.env.ADMIN_PASSWORD || '';
const name = (process.env.ADMIN_NAME || 'Campus Admin').trim();

if (!/^\S+@\S+\.\S+$/.test(email)) {
  console.error('Set ADMIN_EMAIL to a valid email address.');
  process.exit(1);
}
if (password.length < 12 || password.length > 72) {
  console.error('ADMIN_PASSWORD must be 12 to 72 characters.');
  process.exit(1);
}

try {
  await connectDB();
  const passwordHash = await bcrypt.hash(password, 12);
  const existing = await User.findOne({ email });
  if (existing && existing.role !== 'ADMIN') {
    console.error('That email already belongs to a student account. Choose a different admin email.');
    process.exitCode = 1;
  } else if (existing) {
    // Resetting the password also signs out every existing admin session
    await User.updateOne({ _id: existing._id }, { $set: { passwordHash, isRestricted: false }, $inc: { tokenVersion: 1 } });
    console.log(`Admin password updated for ${email}`);
  } else {
    await User.create({ name, email, passwordHash, role: 'ADMIN', isEmailVerified: true });
    console.log(`Admin created: ${email}`);
  }
} finally {
  await disconnectDB();
}
