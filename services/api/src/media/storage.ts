import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { config } from "../config.js";

// Phase 4 media storage. S3 when bucket+region+keys are all set, else local
// disk under MEDIA_DIR (served by GET /media/files/:name).

export type ImageKind = "jpeg" | "png" | "webp";

export const IMAGE_META: Record<
  ImageKind,
  { contentType: string; ext: string }
> = {
  jpeg: { contentType: "image/jpeg", ext: "jpg" },
  png: { contentType: "image/png", ext: "png" },
  webp: { contentType: "image/webp", ext: "webp" },
};

// Magic-byte sniffing: the declared mimetype is never trusted on its own.
export function sniffImage(buf: Buffer): ImageKind | null {
  if (
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    return "jpeg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

export function s3Configured(): boolean {
  return Boolean(
    config.AWS_S3_BUCKET &&
      config.AWS_REGION &&
      config.AWS_ACCESS_KEY_ID &&
      config.AWS_SECRET_ACCESS_KEY,
  );
}

let s3: S3Client | null = null;

function getS3(): S3Client {
  if (!s3) {
    s3 = new S3Client({
      region: config.AWS_REGION!,
      credentials: {
        accessKeyId: config.AWS_ACCESS_KEY_ID!,
        secretAccessKey: config.AWS_SECRET_ACCESS_KEY!,
      },
    });
  }
  return s3;
}

export interface StoredMedia {
  url: string;
  storage: "s3" | "local";
  key: string;
}

// `origin` is the api's public origin, used to build the local file URL.
export async function storeImage(
  tenantId: string,
  buf: Buffer,
  kind: ImageKind,
  origin: string,
): Promise<StoredMedia> {
  const { contentType, ext } = IMAGE_META[kind];
  const name = `${randomUUID()}.${ext}`;
  if (s3Configured()) {
    const key = `tenants/${tenantId}/${name}`;
    await getS3().send(
      new PutObjectCommand({
        Bucket: config.AWS_S3_BUCKET!,
        Key: key,
        Body: buf,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
    return {
      url: `https://${config.AWS_S3_BUCKET}.s3.${config.AWS_REGION}.amazonaws.com/${key}`,
      storage: "s3",
      key,
    };
  }
  const dir = path.resolve(config.MEDIA_DIR);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), buf);
  return { url: `${origin}/media/files/${name}`, storage: "local", key: name };
}

const SAFE_NAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

// Resolve a requested file name inside MEDIA_DIR, or null if it is not one
// of our generated names (path traversal is impossible by construction).
export function localMediaPath(name: string): string | null {
  if (!SAFE_NAME.test(name)) return null;
  const dir = path.resolve(config.MEDIA_DIR);
  const resolved = path.resolve(dir, name);
  return resolved.startsWith(dir + path.sep) ? resolved : null;
}

export function contentTypeForName(name: string): string {
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}
