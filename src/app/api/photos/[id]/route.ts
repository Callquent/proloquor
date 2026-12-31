import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { removeFile } from "@/lib/server/storage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const body = await req.json().catch(() => ({}));
  const data: { caption?: string; excluded?: boolean; exclusionReason?: string } = {};
  if (typeof body.caption === "string") data.caption = body.caption.slice(0, 300);
  if (typeof body.excluded === "boolean") {
    data.excluded = body.excluded;
    data.exclusionReason = body.excluded ? "écartée manuellement" : "";
  }
  if (!Object.keys(data).length) return NextResponse.json({ error: "Rien à modifier." }, { status: 400 });

  try {
    const photo = await prisma.photo.update({
      where: { id: Number((await params).id) },
      data,
      select: { id: true, caption: true, excluded: true, exclusionReason: true },
    });
    return NextResponse.json(photo);
  } catch {
    return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const photo = await prisma.photo.delete({ where: { id: Number((await params).id) } });
    await removeFile(photo.filename);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Photo introuvable." }, { status: 404 });
  }
}
