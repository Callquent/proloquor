import fs from "fs/promises";
import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { rotateBy } from "@/lib/images";
import { ALLOWED_TYPES, filePath, removeFile } from "@/lib/server/storage";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = await req.json().catch(() => ({}));
  const angle = Number(body.angle);
  if (![90, -90, 180].includes(angle)) {
    return NextResponse.json({ error: "Angle invalide." }, { status: 400 });
  }

  const photo = await prisma.photo.findUnique({ where: { id: Number((await params).id) } });
  if (!photo) return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
  if (photo.mimeType === "image/gif") {
    return NextResponse.json({ error: "Le pivotement n'est pas disponible pour les GIF." }, { status: 400 });
  }

  try {
    const input = await fs.readFile(filePath(photo.filename));
    const output = await rotateBy(input, photo.mimeType, angle as 90 | -90 | 180);
    // Nouveau nom de fichier : l'ancienne version en cache n'est plus valide
    const filename = `${randomUUID()}.${ALLOWED_TYPES[photo.mimeType]}`;
    await fs.writeFile(filePath(filename), output);
    await prisma.photo.update({ where: { id: photo.id }, data: { filename, hash: "" } }); // l'empreinte sera recalculée
    await removeFile(photo.filename);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Impossible de pivoter cette photo." }, { status: 500 });
  }
}
