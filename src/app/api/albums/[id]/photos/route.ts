import fs from "fs/promises";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { describeFlag, prepareImage, rotateBy, type Flag } from "@/lib/images";
import { judgeQuality, measureQuality, qualityEnabled, thresholdsFromEnv } from "../../../../../lib/server/quality.mjs";
import { detectRotation } from "@/lib/server/orientation";
import { dHash, duplicatesEnabled } from "@/lib/phash";
import { exclusive, findDuplicate } from "@/lib/server/duplicates";
import { ALLOWED_TYPES, MAX_FILE_SIZE, ensureUploadDir, filePath } from "@/lib/server/storage";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const albumId = Number((await params).id);
  const album = await prisma.album.findUnique({ where: { id: albumId } });
  if (!album) return NextResponse.json({ error: "Album introuvable." }, { status: 404 });

  const form = await req.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) return NextResponse.json({ error: "Aucun fichier reçu." }, { status: 400 });

  await ensureUploadDir();
  const last = await prisma.photo.aggregate({ where: { albumId }, _max: { position: true } });
  let position = (last._max.position ?? -1) + 1;
  let added = 0;
  let rotated = 0;
  let detectionDisabled = false;
  const thresholds = thresholdsFromEnv();
  let qualityDisabled = !qualityEnabled(thresholds); // tous les seuils à 0 : contrôle désactivé
  const qualityErrors: string[] = [];
  const detectionErrors: string[] = [];
  const rejected: { name: string; reason: string }[] = [];
  const duplicates: { name: string; reason: string }[] = [];
  const excluded: { name: string; reason: string }[] = [];

  for (const file of files) {
    const ext = ALLOWED_TYPES[file.type];
    if (!ext) {
      rejected.push({ name: file.name, reason: "format non pris en charge" });
      continue;
    }
    if (file.size > MAX_FILE_SIZE) {
      rejected.push({ name: file.name, reason: "plus de 25 Mo" });
      continue;
    }
    const result = await prepareImage(Buffer.from(await file.arrayBuffer()), file.type);
    if (!result.ok) {
      rejected.push({ name: file.name, reason: "fichier illisible" });
      continue;
    }

    // Qualité (flou, trop sombre, trop claire) : estimée par un petit réseau de neurones local (models/quality.onnx)
    let flagged: Flag | null = null;
    if (!qualityDisabled) {
      const quality = await measureQuality(result.buffer);
      if (!quality.ok) {
        qualityErrors.push(quality.error);
        if (quality.error.startsWith("modèle indisponible")) qualityDisabled = true;
      } else {
        flagged = judgeQuality(quality, thresholds);
      }
    }

    let buffer = result.buffer;
    let turned = result.rotated;
    // Photos sans EXIF : le sens est deviné d'après le contenu, par un modèle exécuté en local
    if (!detectionDisabled && file.type !== "image/gif") {
      const detection = await detectRotation(buffer);
      if (!detection.ok) {
        detectionErrors.push(detection.error);
        if (detection.fatal) detectionDisabled = true;
      } else if (detection.angle !== 0) {
        buffer = await rotateBy(buffer, file.type, detection.angle);
        turned = true;
      }
    }
    // Une photo floue, trop sombre ou trop claire est importée mais écartée du diaporama
    const reason = flagged ? describeFlag(flagged) : "";

    // Doublon : la même photo (ou une version redimensionnée/recompressée) est déjà dans l'album -> non importée
    const hash = duplicatesEnabled() ? await dHash(buffer) : null;
    const filename = `${randomUUID()}.${ext}`;
    const duplicate = await exclusive(async () => {
      const near = hash ? await findDuplicate(albumId, hash) : null;
      if (near !== null) return near;
      await fs.writeFile(filePath(filename), buffer);
      await prisma.photo.create({
        data: {
          albumId,
          filename,
          mimeType: file.type,
          position: position++,
          excluded: !!flagged,
          exclusionReason: reason,
          hash: hash ?? "-",
        },
      });
      return null;
    });
    if (duplicate !== null) {
      const why = duplicate === 0 ? "identique à une photo déjà dans l'album" : "très proche d'une photo déjà dans l'album";
      duplicates.push({ name: file.name, reason: why });
      continue;
    }
    if (turned) rotated++;
    if (flagged) excluded.push({ name: file.name, reason });
    added++;
  }

  const warnings: string[] = [];
  if (detectionDisabled) {
    warnings.push(`Détection automatique du sens indisponible (${detectionErrors[0]}).`);
  } else if (detectionErrors.length) {
    warnings.push(`Détection du sens impossible pour ${detectionErrors.length} photo(s) (${detectionErrors[0]}).`);
  }

  if (qualityErrors.length) {
    warnings.push(`Contrôle de la qualité des photos indisponible (${qualityErrors[0]}).`);
  }

  return NextResponse.json({ added, rotated, excluded, rejected, duplicates, warnings }, { status: 201 });
}
