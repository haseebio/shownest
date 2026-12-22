import mongoose from "mongoose";
import { config } from "../config.js";

// MongoDB side store (Mongoose): activity feed + conversation archive.
// Postgres stays the source of truth. Everything here is fire-and-forget —
// MONGO_URL unset or Mongo down logs once and core flows carry on.

let connecting: Promise<boolean> | null = null;
let warned = false;

function warnOnce(message: string): void {
  if (!warned) {
    console.error(message);
    warned = true;
  }
}

async function ensureConnected(): Promise<boolean> {
  if (!config.MONGO_URL) return false;
  if (mongoose.connection.readyState === 1) return true;
  if (!connecting) {
    connecting = mongoose
      .connect(config.MONGO_URL, {
        serverSelectionTimeoutMS: 2_000,
        bufferCommands: false,
      })
      .then(() => true)
      .catch((err: unknown) => {
        warnOnce(
          `MongoDB unavailable, activity/archive disabled: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        connecting = null;
        return false;
      });
  }
  return connecting;
}

// Warm the connection at boot so a bad MONGO_URL shows in logs early.
export function initMongo(): void {
  if (!config.MONGO_URL) {
    console.log("MONGO_URL not set: activity feed/archive disabled");
    return;
  }
  void ensureConnected();
}

const activitySchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true, index: true },
    actor: { type: String, required: true },
    action: { type: String, required: true },
    entity: { type: String, required: true },
    entityId: { type: String, required: true },
    ts: { type: Date, default: Date.now },
  },
  { collection: "activity_feed" },
);

const archiveSchema = new mongoose.Schema(
  {
    tenantId: { type: String, required: true },
    leadId: { type: String, required: true },
    channel: { type: String, required: true },
    messages: [
      {
        _id: false,
        role: String,
        text: String,
        createdAt: Date,
      },
    ],
    updatedAt: { type: Date, default: Date.now },
  },
  { collection: "conversation_archive" },
);
archiveSchema.index({ tenantId: 1, leadId: 1, channel: 1 }, { unique: true });

const Activity =
  mongoose.models.ActivityFeed ??
  mongoose.model("ActivityFeed", activitySchema);
const Archive =
  mongoose.models.ConversationArchive ??
  mongoose.model("ConversationArchive", archiveSchema);

export interface ActivityInput {
  tenantId: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string;
}

export function recordActivity(input: ActivityInput): void {
  void (async () => {
    try {
      if (!(await ensureConnected())) return;
      await Activity.create({ ...input, ts: new Date() });
    } catch (err) {
      warnOnce(
        `MongoDB activity write failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  })();
}

export interface ArchiveMessage {
  role: string;
  text: string;
  createdAt: Date;
}

export function archiveConversation(input: {
  tenantId: string;
  leadId: string;
  channel: string;
  messages: ArchiveMessage[];
}): void {
  void (async () => {
    try {
      if (!(await ensureConnected())) return;
      await Archive.updateOne(
        {
          tenantId: input.tenantId,
          leadId: input.leadId,
          channel: input.channel,
        },
        {
          $set: { messages: input.messages, updatedAt: new Date() },
        },
        { upsert: true },
      );
    } catch (err) {
      warnOnce(
        `MongoDB archive write failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  })();
}
