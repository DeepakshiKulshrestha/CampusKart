import Conversation from '../models/Conversation.model.js';
import Message from '../models/Message.model.js';
import Product from '../models/Product.model.js';
import { startConversationSchema, sendMessageSchema, validationError } from '../utils/validation.js';
import { OBJECT_ID } from '../utils/http.js';
import { notifyRecipient } from '../services/messageNotification.service.js';
import { emitToUser } from '../services/realtime.js';

// Works for a bare ObjectId and for a populated document alike
const idOf = (x) => String(x?._id ?? x);
const same = (a, b) => idOf(a) === idOf(b);
const otherParty = (conversation, userId) => (same(conversation.buyerId, userId) ? conversation.sellerId : conversation.buyerId);

// Loads a conversation and proves the caller is one of its two participants.
// Anyone else gets 403, whatever id they guess (IDOR protection).
async function loadAsParticipant(req, res) {
  if (!OBJECT_ID.test(req.params.id)) {
    res.status(400).json({ success: false, message: 'Invalid conversation id' });
    return null;
  }
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation) {
    res.status(404).json({ success: false, message: 'Conversation not found' });
    return null;
  }
  if (!same(conversation.buyerId, req.user._id) && !same(conversation.sellerId, req.user._id)) {
    res.status(403).json({ success: false, message: 'You do not have access to this conversation' });
    return null;
  }
  return conversation;
}

// Saves the message, updates the conversation summary and the recipient's unread counter, pushes it live to
// both people, then queues the email. Only runs after validation and the participant checks have passed.
async function saveMessage(conversation, sender, body) {
  const message = await Message.create({ conversationId: conversation._id, senderId: sender._id, body });
  const recipientId = otherParty(conversation, sender._id);
  const unreadField = same(recipientId, conversation.buyerId) ? 'buyerUnread' : 'sellerUnread';

  await Conversation.updateOne(
    { _id: conversation._id },
    { $set: { lastMessageAt: message.createdAt, lastMessagePreview: body.slice(0, 140) }, $inc: { [unreadField]: 1 } }
  );

  const payload = { conversationId: String(conversation._id), message };
  emitToUser(recipientId, 'message:new', payload);
  emitToUser(sender._id, 'message:new', payload); // the sender's other tabs
  notifyRecipient(message._id, recipientId);
  return message;
}

function describe(conversation, userId) {
  const isBuyer = same(conversation.buyerId, userId);
  const other = isBuyer ? conversation.sellerId : conversation.buyerId;
  const product = conversation.productId;
  return {
    id: conversation._id,
    productId: product?._id || product,
    productTitle: product?.title,
    productImage: product?.images?.[0],
    productStatus: product?.status,
    youAre: isBuyer ? 'buyer' : 'seller',
    otherUser: { id: other?._id || other, name: other?.name },
    lastMessageAt: conversation.lastMessageAt,
    lastMessagePreview: conversation.lastMessagePreview,
    unread: isBuyer ? conversation.buyerUnread : conversation.sellerUnread,
  };
}

// POST /api/conversations  { productId, message }
// "Contact seller": opens the buyer's existing conversation for this product, or creates it, and sends the message.
async function startConversation(req, res, next) {
  const parsed = startConversationSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);
  const { productId, message: body } = parsed.data;

  try {
    const product = await Product.findById(productId).select('sellerId status');
    if (!product || product.status === 'REMOVED') {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    if (same(product.sellerId, req.user._id)) {
      return res.status(400).json({ success: false, message: 'You cannot message yourself about your own listing' });
    }

    const filter = { productId, buyerId: req.user._id };
    let conversation = await Conversation.findOne(filter);
    let created = false;
    if (!conversation) {
      try {
        conversation = await Conversation.create({ ...filter, sellerId: product.sellerId });
        created = true;
      } catch (err) {
        if (err.code !== 11000) throw err;
        conversation = await Conversation.findOne(filter); // double-click race: another request just created it
      }
    }

    const message = await saveMessage(conversation, req.user, body);
    return res.status(created ? 201 : 200).json({ success: true, created, conversationId: conversation._id, message });
  } catch (err) {
    next(err);
  }
}

// GET /api/conversations  — only the caller's own conversations
async function listConversations(req, res, next) {
  try {
    const conversations = await Conversation.find({ $or: [{ buyerId: req.user._id }, { sellerId: req.user._id }] })
      .sort({ lastMessageAt: -1 })
      .limit(100)
      .populate('productId', 'title images status')
      .populate('buyerId', 'name')
      .populate('sellerId', 'name');
    return res.json({ success: true, conversations: conversations.map((c) => describe(c, req.user._id)) });
  } catch (err) {
    next(err);
  }
}

// GET /api/conversations/unread-count
async function unreadCount(req, res, next) {
  try {
    const [asBuyer, asSeller] = await Promise.all([
      Conversation.aggregate([{ $match: { buyerId: req.user._id } }, { $group: { _id: null, n: { $sum: '$buyerUnread' } } }]),
      Conversation.aggregate([{ $match: { sellerId: req.user._id } }, { $group: { _id: null, n: { $sum: '$sellerUnread' } } }]),
    ]);
    return res.json({ success: true, unread: (asBuyer[0]?.n || 0) + (asSeller[0]?.n || 0) });
  } catch (err) {
    next(err);
  }
}

// GET /api/conversations/:id/messages
async function getMessages(req, res, next) {
  try {
    const conversation = await loadAsParticipant(req, res);
    if (!conversation) return;
    await conversation.populate([
      { path: 'productId', select: 'title images status' },
      { path: 'buyerId', select: 'name' },
      { path: 'sellerId', select: 'name' },
    ]);
    const messages = await Message.find({ conversationId: conversation._id }).sort({ createdAt: 1 }).limit(500);
    return res.json({ success: true, conversation: describe(conversation, req.user._id), messages });
  } catch (err) {
    next(err);
  }
}

// POST /api/conversations/:id/messages  { message }
async function sendMessage(req, res, next) {
  const parsed = sendMessageSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed.error);

  try {
    const conversation = await loadAsParticipant(req, res);
    if (!conversation) return;
    const message = await saveMessage(conversation, req.user, parsed.data.message);
    return res.status(201).json({ success: true, message });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/conversations/:id/read — marks the OTHER person's messages as read and clears my unread counter
async function markRead(req, res, next) {
  try {
    const conversation = await loadAsParticipant(req, res);
    if (!conversation) return;
    const now = new Date();
    await Message.updateMany(
      { conversationId: conversation._id, senderId: { $ne: req.user._id }, isRead: false },
      { $set: { isRead: true, readAt: now } }
    );
    const field = same(conversation.buyerId, req.user._id) ? 'buyerUnread' : 'sellerUnread';
    await Conversation.updateOne({ _id: conversation._id }, { $set: { [field]: 0 } });
    emitToUser(otherParty(conversation, req.user._id), 'conversation:read', { conversationId: String(conversation._id), readAt: now });
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

export { startConversation, listConversations, unreadCount, getMessages, sendMessage, markRead };
