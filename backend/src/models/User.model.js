import mongoose from 'mongoose';
import { ROLES, URL_REGEX } from './constants.js';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true, minlength: 2, maxlength: 60 },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true, // unique index (Week 2)
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Invalid email'],
    },
    passwordHash: { type: String, required: true, select: false }, // never returned unless .select('+passwordHash')
    role: { type: String, enum: ROLES, default: 'STUDENT' },
    profileImage: {
      type: String,
      default: '',
      validate: { validator: (v) => !v || URL_REGEX.test(v), message: 'profileImage must be a Cloudinary URL' },
    },
    isRestricted: { type: Boolean, default: false },
    // Students must confirm their @thapar.edu mailbox before they can sign in. Admins are created by a backend script.
    isEmailVerified: { type: Boolean, default: false },
    // Bumped on password reset: every JWT issued earlier carries the old number and stops working
    tokenVersion: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_, r) => {
        delete r.passwordHash;
        delete r.tokenVersion;
        delete r.__v;
        return r;
      },
    },
  }
);

userSchema.index({ role: 1, createdAt: -1 }); // admin user lists

const User = mongoose.model('User', userSchema);
export default User;
