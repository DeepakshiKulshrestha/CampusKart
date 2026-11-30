import MessageNotification from '../models/MessageNotification.model.js';
import Message from '../models/Message.model.js';
import Conversation from '../models/Conversation.model.js';
import User from '../models/User.model.js';
import Product from '../models/Product.model.js';
import { sendNewMessageEmail, sendNewReplyEmail } from './email.service.js';

const MAX_ATTEMPTS = 5;
const RETRY_AFTER_MS = 2 * 60 * 1000;

// Builds and sends the email for one saved message. The recipient is the other person in the conversation,
// never the sender. A buyer's message to the seller is a "New Message"; the seller's answer is a "New Reply".
async function deliver(messageId) {
  const message = await Message.findById(messageId);
  if (!message) return { ok: false, error: 'Message no longer exists' };
  const conversation = await Conversation.findById(message.conversationId);
  if (!conversation) return { ok: false, error: 'Conversation no longer exists' };

  const senderIsBuyer = String(message.senderId) === String(conversation.buyerId);
  const recipientId = senderIsBuyer ? conversation.sellerId : conversation.buyerId;
  const [sender, recipient, product] = await Promise.all([
    User.findById(message.senderId).select('name'),
    User.findById(recipientId).select('name email isRestricted'),
    Product.findById(conversation.productId).select('title'),
  ]);
  if (!recipient || recipient.isRestricted) return { ok: false, error: 'Recipient unavailable' };

  const productTitle = product?.title || 'a listing';
  const preview = message.body.length > 120 ? `${message.body.slice(0, 117)}...` : message.body;
  return senderIsBuyer
    ? sendNewMessageEmail({ recipient, productTitle, preview })
    : sendNewReplyEmail({ recipient, senderName: sender?.name || 'The seller', productTitle });
}

async function attempt(notification) {
  let result;
  try {
    result = await deliver(notification.messageId);
  } catch (err) {
    result = { ok: false, error: err.message };
  }
  notification.attempts += 1;
  if (result.ok) {
    notification.status = 'SENT';
    notification.sentAt = new Date();
    notification.lastError = '';
  } else {
    notification.status = notification.attempts >= MAX_ATTEMPTS ? 'GAVE_UP' : 'FAILED';
    notification.lastError = String(result.error || 'unknown error').slice(0, 500);
  }
  await notification.save();
}

// Called after a message has been SAVED (never for a failed save). Runs in the background: the sender's
// request does not wait for the email, and a mail failure never loses or blocks the message.
// The unique messageId means a second call for the same message creates nothing, so no duplicate emails.
function notifyRecipient(messageId, recipientId) {
  setImmediate(async () => {
    try {
      const notification = await MessageNotification.create({ messageId, recipientId });
      await attempt(notification);
    } catch (err) {
      if (err.code !== 11000) console.error('[notify] could not record notification:', err.message);
    }
  });
}

// Re-sends emails that failed earlier (mail outage, bad key). Started on an interval from index.js.
async function retryFailedNotifications() {
  const due = await MessageNotification.find({
    status: 'FAILED',
    attempts: { $lt: MAX_ATTEMPTS },
    updatedAt: { $lt: new Date(Date.now() - RETRY_AFTER_MS) },
  }).limit(25);
  for (const notification of due) await attempt(notification);
}

export { notifyRecipient, retryFailedNotifications };
