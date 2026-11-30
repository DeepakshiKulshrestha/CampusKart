import { Router } from 'express';
import {
  register,
  login,
  forgotPassword,
  resetPassword,
  logout,
  getMe,
  updateMe,
} from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';
import { recoveryLimiter } from '../middleware/rateLimiter.js';

// Mounted at /api/auth
const authRouter = Router();
authRouter.post('/register', register);
authRouter.post('/login', login);
authRouter.post('/logout', logout);
authRouter.post('/forgot-password', recoveryLimiter, forgotPassword);
authRouter.post('/reset-password', recoveryLimiter, resetPassword);

// Mounted at /api/users
const userRouter = Router();
userRouter.get('/me', protect, getMe);
userRouter.put('/me', protect, updateMe);

export { authRouter, userRouter };
