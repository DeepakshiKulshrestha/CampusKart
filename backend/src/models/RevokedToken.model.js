import mongoose from 'mongoose';

// Logout revokes the token's unique id (jti) until the token would have expired anyway.
const revokedTokenSchema = new mongoose.Schema({
  jti: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
});

revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // Mongo removes the row once the JWT has expired

const RevokedToken = mongoose.model('RevokedToken', revokedTokenSchema);
export default RevokedToken;
