import mongoose from 'mongoose';

// One collection for both kinds of one-time email links. Only the SHA-256 hash of the token is stored,
// so a database leak does not leak usable links. Mongo's TTL index deletes rows after they expire.
const emailTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['EMAIL_VERIFICATION', 'PASSWORD_RESET'], required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

emailTokenSchema.index({ userId: 1, type: 1 });
emailTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 }); // keep a day past expiry, then drop

const EmailToken = mongoose.model('EmailToken', emailTokenSchema);
export default EmailToken;
