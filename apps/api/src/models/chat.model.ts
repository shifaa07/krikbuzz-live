import crypto from 'node:crypto';
import mongoose, { Schema, type Model } from 'mongoose';
import type { ModerationStatus } from '@krikbuzz/shared';

export interface IChatMessage {
  _id: string;
  matchId: string;
  userId: string;
  body: string;
  moderationStatus: ModerationStatus;
  moderationReason: string | null;
  flaggedByAi: boolean;
  createdAt: Date;
}

const chatMessageSchema = new Schema<IChatMessage>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    matchId: { type: String, ref: 'Match', required: true },
    userId: { type: String, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 280 },
    moderationStatus: {
      type: String,
      enum: ['APPROVED', 'FLAGGED', 'BLOCKED'],
      default: 'APPROVED',
      required: true,
    },
    moderationReason: { type: String, default: null },
    flaggedByAi: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

chatMessageSchema.index({ matchId: 1, moderationStatus: 1, createdAt: -1 });
chatMessageSchema.index({ userId: 1, moderationStatus: 1, createdAt: -1 });

export const ChatMessageModel: Model<IChatMessage> =
  mongoose.models.ChatMessage || mongoose.model<IChatMessage>('ChatMessage', chatMessageSchema);

