import { Router } from "express";
import { ROLES } from "../auth/roles.js";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { userReadLimiter, userWriteLimiter } from "../middleware/rateLimit.js";
import { updateWhatsappSettingsSchema } from "../viewings/schema.js";
import { recordAudit } from "../audit/log.js";
import { parse, wrap } from "./helpers.js";

// Tenant settings: subdomain + WhatsApp number routing. Any role may read;
// only owner/admin may change the WhatsApp number (it routes inbound
// buyer messages, so it is an agency-level setting).
export const settingsRouter = Router();
settingsRouter.use(requireAuth, requireRole(...ROLES));
settingsRouter.use(userReadLimiter, userWriteLimiter);

interface SettingsRow {
  subdomain: string | null;
  whatsapp_phone_number_id: string | null;
}

function toSettings(row: SettingsRow) {
  return {
    subdomain: row.subdomain,
    whatsappPhoneNumberId: row.whatsapp_phone_number_id,
    whatsappConfigured: Boolean(
      config.WHATSAPP_TOKEN && row.whatsapp_phone_number_id,
    ),
  };
}

async function loadSettings(tenantId: string): Promise<SettingsRow> {
  const res = await pool.query<SettingsRow>(
    "SELECT subdomain, whatsapp_phone_number_id FROM tenants WHERE id = $1",
    [tenantId],
  );
  const row = res.rows[0];
  if (!row) throw new HttpError(404, "tenant_not_found", "Agency not found");
  return row;
}

settingsRouter.get(
  "/",
  wrap(async (req, res) => {
    res.json(toSettings(await loadSettings(req.auth!.tenantId)));
  }),
);

settingsRouter.patch(
  "/whatsapp",
  requireRole("owner", "admin"),
  wrap(async (req, res) => {
    const { phoneNumberId } = parse(updateWhatsappSettingsSchema, req.body);
    try {
      const res2 = await pool.query<SettingsRow>(
        `UPDATE tenants SET whatsapp_phone_number_id = $1
         WHERE id = $2
         RETURNING subdomain, whatsapp_phone_number_id`,
        [phoneNumberId, req.auth!.tenantId],
      );
      const row = res2.rows[0];
      if (!row) {
        throw new HttpError(404, "tenant_not_found", "Agency not found");
      }
      recordAudit({
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        action: "settings.whatsapp_update",
        entity: "tenant",
        entityId: req.auth!.tenantId,
        meta: { configured: Boolean(phoneNumberId) },
      });
      res.json(toSettings(row));
    } catch (err) {
      if ((err as { code?: string }).code === "23505") {
        throw new HttpError(
          409,
          "whatsapp_number_taken",
          "That WhatsApp number is already connected to another agency",
        );
      }
      throw err;
    }
  }),
);
