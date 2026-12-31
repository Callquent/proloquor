import fs from "fs/promises";
import path from "path";

export const UPLOAD_DIR = path.resolve(process.env.DATA_DIR || "./data", "uploads");

export const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export const MAX_FILE_SIZE = 25 * 1024 * 1024;

export const filePath = (name: string) => path.join(UPLOAD_DIR, path.basename(name));

export async function ensureUploadDir() {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
}

// Versions réduites (miniature, taille d'affichage), générées à la demande et mises en cache sur disque
export const CACHE_DIR = path.resolve(process.env.DATA_DIR || "./data", "cache");
export type Variant = "thumb" | "display";
export const stem = (filename: string) => path.parse(filename).name;
export const variantPath = (filename: string, variant: Variant) =>
  path.join(CACHE_DIR, variant, `${stem(filename)}.webp`);

export async function removeFile(name: string) {
  await fs.unlink(filePath(name)).catch(() => {});
  await Promise.all(
    (["thumb", "display"] as const).map((v) => fs.unlink(variantPath(name, v)).catch(() => {}))
  );
}
