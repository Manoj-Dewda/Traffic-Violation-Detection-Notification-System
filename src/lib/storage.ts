import "server-only";
import path from "node:path";
import { del, put } from "@vercel/blob";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { features } from "@/lib/env";
import { logger } from "@/lib/logger";

export const MAX_EVIDENCE_BYTES = 4 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export class EvidenceError extends Error {}

function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  )
    return "image/webp";
  return null;
}

/**
 * Stores an evidence image and returns its public URL.
 * - Vercel Blob when BLOB_READ_WRITE_TOKEN is configured (production).
 * - public/uploads on local development.
 * - Otherwise the image is dropped (the violation is still recorded).
 */
export async function storeEvidence(file: File, key: string): Promise<string | null> {
  if (file.size > MAX_EVIDENCE_BYTES) throw new EvidenceError("Image exceeds 4 MB limit");
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Trust the file's magic bytes, not the client-declared content type.
  const type = sniffImageType(bytes);
  if (!type || !ALLOWED_TYPES.has(type)) throw new EvidenceError("Image must be JPEG, PNG or WebP");
  const ext = type.split("/")[1].replace("jpeg", "jpg");
  const name = `evidence/${key}.${ext}`;

  if (features.blob) {
    const blob = await put(name, Buffer.from(bytes), { access: "public", contentType: type, addRandomSuffix: true });
    return blob.url;
  }
  if (process.env.NODE_ENV !== "production") {
    const dir = path.join(process.cwd(), "public", "uploads", "evidence");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${key}.${ext}`), bytes);
    return `/uploads/${name}`;
  }
  logger.warn("evidence.dropped", { reason: "BLOB_READ_WRITE_TOKEN not configured", key });
  return null;
}

/** Best-effort removal of an evidence file that ended up unreferenced (e.g. duplicate report). */
export async function deleteEvidence(url: string): Promise<void> {
  try {
    if (url.startsWith("https://") && features.blob) await del(url);
    else if (url.startsWith("/uploads/") && process.env.NODE_ENV !== "production") {
      await unlink(path.join(process.cwd(), "public", url));
    }
  } catch (err) {
    logger.warn("evidence.delete_failed", { url, error: String(err) });
  }
}
