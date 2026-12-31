import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { stem } from "@/lib/server/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const albums = await prisma.album.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { photos: true } },
      // Couverture : la première photo du diaporama, à défaut la première photo écartée
      photos: {
        orderBy: [{ excluded: "asc" }, { position: "asc" }, { id: "asc" }],
        take: 1,
        select: { id: true, filename: true },
      },
    },
  });
  const excludedGroups = await prisma.photo.groupBy({
    by: ["albumId"],
    where: { excluded: true },
    _count: { _all: true },
  });
  const excludedBy = new Map<number, number>(
    excludedGroups.map((g: { albumId: number; _count: { _all: number } }) => [g.albumId, g._count._all])
  );
  return NextResponse.json(
    albums.map((a) => ({
      id: a.id,
      name: a.name,
      count: a._count.photos,
      excludedCount: excludedBy.get(a.id) ?? 0,
      coverId: a.photos[0]?.id ?? null,
      coverVersion: a.photos[0] ? stem(a.photos[0].filename) : null,
    }))
  );
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const name = String(body.name ?? "").trim();
  if (!name) {
    return NextResponse.json({ error: "Le nom de l'album est requis." }, { status: 400 });
  }
  const album = await prisma.album.create({ data: { name } });
  return NextResponse.json(album, { status: 201 });
}
