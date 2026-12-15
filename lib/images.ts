import sharp from "sharp";
import type { Sharp } from "sharp";

// Une photo de mauvaise qualité est quand même importée : elle est signalée pour être écartée du diaporama.
// Flou, photo trop sombre et photo trop claire sont estimés ensemble par un réseau de neurones (voir lib/quality.mjs).
export type Flag = { reason: "sombre" | "claire" | "floue"; score?: number };

export type PrepareResult =
  | { ok: true; buffer: Buffer; rotated: boolean }
  | { ok: false; reason: "illisible" };

export function describeFlag(flag: Flag): string {
  switch (flag.reason) {
    case "sombre":
      return "trop sombre";
    case "claire":
      return "trop claire";
    default:
      return "trop floue";
  }
}

function encode(img: Sharp, mimeType: string): Promise<Buffer> {
  switch (mimeType) {
    case "image/png":
      return img.png().toBuffer();
    case "image/webp":
      return img.webp({ quality: 92 }).toBuffer();
    case "image/avif":
      return img.avif({ quality: 60 }).toBuffer();
    default:
      return img.jpeg({ quality: 92 }).toBuffer();
  }
}

// Lit l'orientation EXIF et fait pivoter les pixels en conséquence
function applyOrientation(input: Buffer, mimeType: string) {
  return encode(sharp(input).rotate(), mimeType);
}

// Rotation manuelle (photos sans EXIF mais enregistrées de travers)
export function rotateBy(input: Buffer, mimeType: string, angle: 90 | 180 | 270 | -90) {
  return encode(sharp(input).rotate(angle), mimeType);
}

export async function prepareImage(input: Buffer, mimeType: string): Promise<PrepareResult> {
  try {
    const meta = await sharp(input).metadata();

    // Redressement : uniquement si l'EXIF indique une rotation, et jamais pour les images animées
    const needsRotation = !!meta.orientation && meta.orientation > 1;
    const animated = (meta.pages ?? 1) > 1;
    if (needsRotation && !animated) {
      return { ok: true, buffer: await applyOrientation(input, mimeType), rotated: true };
    }
    return { ok: true, buffer: input, rotated: false };
  } catch {
    return { ok: false, reason: "illisible" };
  }
}
