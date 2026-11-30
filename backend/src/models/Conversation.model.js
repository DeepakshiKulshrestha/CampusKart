import mongoose from 'mongoose';

// One conversation per (product, buyer): the seller is always the product's seller.
const conversationSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    buyerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    lastMessageAt: { type: Date, default: Date.now },
    lastMessagePreview: { type: String, default: '', maxlength: 140 },
    // Unread counters per side, kept in step with Message.isRead so the inbox needs no aggregation
    buyerUnread: { type: Number, default: 0, min: 0 },
    sellerUnread: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

// No duplicate conversations: a second "Contact seller" reopens the existing one
conversationSchema.index({ productId: 1, buyerId: 1 }, { unique: true });
conversationSchema.index({ buyerId: 1, lastMessageAt: -1 });
conversationSchema.index({ sellerId: 1, lastMessageAt: -1 });

const Conversation = mongoose.model('Conversation', conversationSchema);
export default Conversation;
