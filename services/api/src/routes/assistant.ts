import { Router } from "express";
import { z } from "zod";
import { answerAssistant } from "../assistant/answer.js";
import { recordAudit } from "../audit/log.js";
import { ROLES } from "../auth/roles.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { userWriteLimiter } from "../middleware/rateLimit.js";
import { parse, wrap } from "./helpers.js";

// Agent assistant chat: authenticated, tenant-scoped, deterministic answers
// from the agent's own data (see assistant/answer.ts). POST because the
// question is a body; limited like other authed writes.
export const assistantRouter = Router();
assistantRouter.use(requireAuth, requireRole(...ROLES));
assistantRouter.use(userWriteLimiter);

const chatSchema = z
  .object({ message: z.string().trim().min(1).max(500) })
  .strict();

assistantRouter.post(
  "/chat",
  wrap(async (req, res) => {
    const { message } = parse(chatSchema, req.body);
    const answer = await answerAssistant(req.auth!.tenantId, message);
    recordAudit({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      action: "assistant.chat",
      entity: "assistant",
      meta: { intent: answer.intent },
    });
    res.json(answer);
  }),
);
