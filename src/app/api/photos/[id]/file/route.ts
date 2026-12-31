import fs from "fs/promises";
import { prisma } from "@/lib/db";
import { filePath, stem } from "@/lib/server/storage";
import { getVariant } from "@/lib/server/variants";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const photo = await prisma.photo.findUnique({ where: { id: Number((await params).id) } });
  if (!photo) return new Response("Photo introuvable", { status: 404 });

  const search = new URL(req.url).searchParams;
  const size = search.get("size");
  const variant = size === "thumb" || size === "display" ? size : null;

  // L'URL contient la version de la photo : si elle correspond, le navigateur peut garder le fichier indéfiniment
  const versioned = search.get("v") === stem(photo.filename);
  const cacheControl = versioned ? "public, max-age=31536000, immutable" : "no-cache";
  const etag = `"${stem(photo.filename)}-${variant ?? "original"}"`;

  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": cacheControl } });
  }

  try {
    // Les GIF (éventuellement animés) sont toujours servis tels quels
    const reduced = variant && photo.mimeType !== "image/gif";
    const data = await fs.readFile(reduced ? await getVariant(photo.filename, variant) : filePath(photo.filename));
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": reduced ? "image/webp" : photo.mimeType,
        ETag: etag,
        "Cache-Control": cacheControl,
      },
    });
  } catch {
    return new Response("Fichier introuvable", { status: 404 });
  }
}
