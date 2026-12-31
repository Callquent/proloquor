import { Readable } from "stream";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { buildOdp, buildPptx, buildZip, safeName } from "@/lib/server/export";

export const dynamic = "force-dynamic";

// Au-delà, la génération en mémoire devient trop lourde : le ZIP reste disponible
const MAX_SLIDES = 300;

const TYPES = {
  zip: "application/zip",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odp: "application/vnd.oasis.opendocument.presentation",
} as const;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const format = new URL(req.url).searchParams.get("format");
  if (format !== "zip" && format !== "pptx" && format !== "odp") {
    return NextResponse.json({ error: "Format d'export inconnu." }, { status: 400 });
  }

  const album = await prisma.album.findUnique({
    where: { id },
    include: {
      // Seules les photos du diaporama sont exportées (pas les photos écartées)
      photos: {
        where: { excluded: false },
        orderBy: [{ position: "asc" }, { id: "asc" }],
        select: { filename: true, caption: true },
      },
    },
  });
  if (!album) return NextResponse.json({ error: "Album introuvable." }, { status: 404 });
  if (!album.photos.length) return NextResponse.json({ error: "Aucune photo dans le diaporama de cet album." }, { status: 400 });
  if (format !== "zip" && album.photos.length > MAX_SLIDES) {
    return NextResponse.json(
      { error: `Trop de photos pour une présentation (${MAX_SLIDES} maximum). Utilisez l'archive ZIP.` },
      { status: 400 }
    );
  }

  const base = safeName(album.name) || "album";
  const ascii = base.replace(/[^\x20-\x7e]/g, "_");
  const headers = {
    "Content-Type": TYPES[format],
    "Content-Disposition": `attachment; filename="${ascii}.${format}"; filename*=UTF-8''${encodeURIComponent(base)}.${format}`,
    "Cache-Control": "no-store",
  };

  try {
    if (format === "zip") {
      const stream = await buildZip(album.photos);
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream, { headers });
    }
    const data =
      format === "pptx" ? await buildPptx(album.photos, album.name) : await buildOdp(album.photos, album.name);
    return new Response(new Uint8Array(data), { headers });
  } catch {
    return NextResponse.json({ error: "L'export a échoué." }, { status: 500 });
  }
}
