import { Router, type RequestHandler } from "express";
import multer from "multer";
import { recordAudit } from "../audit/log.js";
import { ROLES } from "../auth/roles.js";
import {
  IMAGE_META,
  contentTypeForName,
  localMediaPath,
  sniffImage,
  storeImage,
} from "../media/storage.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { userWriteLimiter } from "../middleware/rateLimit.js";
import { wrap } from "./helpers.js";

// Phase 4 media: image upload (S3 or local disk) + local file serving.
export const mediaRouter = Router();

const MAX_BYTES = 5 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
});

const singleFile: RequestHandler = (req, res, next) => {
  upload.single("file")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        next(new HttpError(413, "file_too_large", "File must be at most 5MB"));
        return;
      }
      next(new HttpError(400, "upload_error", err.message));
      return;
    }
    next(err as Error | undefined);
  });
};

mediaRouter.post(
  "/upload",
  requireAuth,
  requireRole(...ROLES),
  userWriteLimiter,
  singleFile,
  wrap(async (req, res) => {
    const file = req.file;
    if (!file) {
      throw new HttpError(
        400,
        "validation_error",
        "Multipart field 'file' is required",
        { file: ["is required"] },
      );
    }
    const kind = sniffImage(file.buffer);
    if (!kind || IMAGE_META[kind].contentType !== file.mimetype) {
      throw new HttpError(
        400,
        "unsupported_media_type",
        "Only JPEG, PNG, or WebP images are allowed",
      );
    }
    const origin = `${req.protocol}://${req.get("host") ?? "localhost"}`;
    const stored = await storeImage(
      req.auth!.tenantId,
      file.buffer,
      kind,
      origin,
    );
    recordAudit({
      tenantId: req.auth!.tenantId,
      actorUserId: req.auth!.userId,
      action: "media.upload",
      entity: "media",
      entityId: stored.key,
      meta: {
        storage: stored.storage,
        contentType: IMAGE_META[kind].contentType,
        sizeBytes: file.size,
      },
    });
    res.status(201).json({ url: stored.url, storage: stored.storage });
  }),
);

// Local-disk files only (S3 uploads are served by S3). Names are generated
// uuids, so immutable caching is safe. Public: listing photos are public.
mediaRouter.get(
  "/files/:name",
  wrap(async (req, res) => {
    const name = req.params.name!;
    const filePath = localMediaPath(name);
    if (!filePath) {
      throw new HttpError(404, "media_not_found", "File not found");
    }
    res.set({
      "Content-Type": contentTypeForName(name),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      // Listing photos are public and the web app is a different origin:
      // helmet's default same-origin CORP made browsers block the <img>
      // (broken photo on listing detail, Dec 16 desktop test).
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({
          error: "media_not_found",
          message: "File not found",
        });
      }
    });
  }),
);
