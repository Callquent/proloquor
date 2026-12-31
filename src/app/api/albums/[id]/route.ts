import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { removeFile, stem } from "@/lib/server/storage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const album = await prisma.album.findUnique({
    where: { id: Number((await params).id) },
    include: {
      photos: {
        orderBy: [{ position: "asc" }, { id: "asc" }],
        select: { id: true, caption: true, position: true, filename: true, excluded: true, exclusionReason: true },
      },
    },
  });
  if (!album) return NextResponse.json({ error: "Album introuvable." }, { status: 404 });
  return NextResponse.json({
    id: album.id,
    name: album.name,
    photos: album.photos.map(({ filename, ...p }) => ({ ...p, version: stem(filename) })),
  });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: "Le nom de l'album est requis." }, { status: 400 });
  try {
    const album = await prisma.album.update({ where: { id: Number((await params).id) }, data: { name } });
    return NextResponse.json(album);
  } catch {
    return NextResponse.json({ error: "Album introuvable." }, { status: 404 });
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const id = Number((await params).id);
  const photos = await prisma.photo.findMany({ where: { albumId: id }, select: { filename: true } });
  try {
    await prisma.album.delete({ where: { id } });
  } catch {
    return NextResponse.json({ error: "Album introuvable." }, { status: 404 });
  }
  await Promise.all(photos.map((p) => removeFile(p.filename)));
  return NextResponse.json({ ok: true });
}
