import mongoose from 'mongoose';

// Tracks the email sent for each chat message. The unique messageId is what stops duplicate emails,
// and FAILED rows are picked up by the retry job, so a mail outage never loses a message.
const messageNotificationSchema = new mongoose.Schema(
  {
    messageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', required: true, unique: true },
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['PENDING', 'SENT', 'FAILED', 'GAVE_UP'], default: 'PENDING' },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: '', maxlength: 500 },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

messageNotificationSchema.index({ status: 1, updatedAt: 1 });

const MessageNotification = mongoose.model('MessageNotification', messageNotificationSchema);
export default MessageNotification;
