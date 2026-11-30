import { Router } from 'express';
import {
  startConversation,
  listConversations,
  unreadCount,
  getMessages,
  sendMessage,
  markRead,
} from '../controllers/chatController.js';
import { protect } from '../middleware/auth.js';
import { messageLimiter } from '../middleware/rateLimiter.js';

// Mounted at /api/conversations. Everything requires a logged-in, verified user.
const chatRouter = Router();
chatRouter.use(protect);

chatRouter.get('/', listConversations);
chatRouter.get('/unread-count', unreadCount); // must stay above "/:id"
chatRouter.post('/', messageLimiter, startConversation);
chatRouter.get('/:id/messages', getMessages);
chatRouter.post('/:id/messages', messageLimiter, sendMessage);
chatRouter.patch('/:id/read', markRead);

export default chatRouter;
