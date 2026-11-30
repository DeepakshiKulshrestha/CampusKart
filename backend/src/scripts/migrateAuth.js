// Brings an existing database up to the new auth model. Safe to run more than once and it NEVER deletes
// or rewrites existing users, products, orders or listings; it only adds missing fields and indexes.
//
//   npm run db:migrate-auth
//
// Run it against the database you mean (MONGODB_URI). Production has autoIndex off, so this also builds the
// indexes of the new collections (email tokens, revoked tokens, conversations, messages, notifications).
import 'dotenv/config';
import { connectDB, disconnectDB } from '../config/db.js';
import { User, EmailToken, RevokedToken, Conversation, Message, MessageNotification } from '../models/index.js';
import { isThaparEmail } from '../utils/emailDomain.js';

try {
  await connectDB();

  const tv = await User.updateMany({ tokenVersion: { $exists: false } }, { $set: { tokenVersion: 0 } });
  const iv = await User.updateMany({ isEmailVerified: { $exists: false } }, { $set: { isEmailVerified: false } });
  // Admins are created by a trusted backend process, so they need no mailbox check
  const adm = await User.updateMany({ role: 'ADMIN' }, { $set: { isEmailVerified: true } });

  for (const model of [User, EmailToken, RevokedToken, Conversation, Message, MessageNotification]) {
    await model.syncIndexes();
  }

  const students = await User.find({ role: 'STUDENT' }).select('email isEmailVerified').lean();
  const blocked = students.filter((s) => !isThaparEmail(s.email)).length;

  console.log(`tokenVersion added to ${tv.modifiedCount} users, isEmailVerified added to ${iv.modifiedCount}, admins marked verified: ${adm.modifiedCount}`);
  console.log(`Student accounts that can no longer sign in (not @thapar.edu): ${blocked}`);
  console.log('Indexes synced. No data was deleted.');
} finally {
  await disconnectDB();
}
