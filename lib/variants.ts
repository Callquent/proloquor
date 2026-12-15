import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { filePath, variantPath, type Variant } from "@/lib/storage";

// Plus grand côté et qualité WebP de chaque version
const SPECS: Record<Variant, { max: number; quality: number }> = {
  thumb: { max: 640, quality: 78 },
  display: { max: 2200, quality: 85 },
};

const pending = new Map<string, Promise<void>>();

async function exists(p: string) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

// Renvoie le chemin de la version réduite, en la générant au premier appel.
// Plusieurs demandes simultanées pour la même photo ne déclenchent qu'un seul calcul.
export async function getVariant(filename: string, variant: Variant): Promise<string> {
  const out = variantPath(filename, variant);
  if (await exists(out)) return out;

  let job = pending.get(out);
  if (!job) {
    job = (async () => {
      await fs.mkdir(path.dirname(out), { recursive: true });
      const tmp = `${out}.${process.pid}.${Date.now()}.tmp`;
      const { max, quality } = SPECS[variant];
      try {
        await sharp(filePath(filename))
          .rotate()
          .resize(max, max, { fit: "inside", withoutEnlargement: true })
          .webp({ quality })
          .toFile(tmp);
        await fs.rename(tmp, out);
      } catch (e) {
        await fs.rm(tmp, { force: true });
        throw e;
      }
    })().finally(() => pending.delete(out));
    pending.set(out, job);
  }
  await job;
  return out;
}
