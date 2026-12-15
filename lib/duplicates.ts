import fs from "fs/promises";
import { prisma } from "@/lib/prisma";
import { dHash, nearest } from "@/lib/phash";
import { filePath } from "@/lib/storage";

// Les photos arrivent en parallèle (une requête par photo) : la recherche de doublon et l'enregistrement se font
// à tour de rôle, sinon deux doublons envoyés ensemble passeraient tous les deux.
let chain: Promise<unknown> = Promise.resolve();
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}

async function fileHash(filename: string): Promise<string | null> {
  try {
    return await dHash(await fs.readFile(filePath(filename)));
  } catch {
    return null;
  }
}

// Distance au doublon le plus proche dans l'album (0 = identique), ou null s'il n'y en a pas.
// Les photos importées avant l'ajout des empreintes n'en ont pas : on la calcule une seule fois ("-" = non comparable).
export async function findDuplicate(albumId: number, hash: string): Promise<number | null> {
  const photos = await prisma.photo.findMany({
    where: { albumId },
    select: { id: true, filename: true, hash: true },
  });
  const known: string[] = [];
  for (const p of photos) {
    let h = p.hash;
    if (!h) {
      h = (await fileHash(p.filename)) ?? "-";
      await prisma.photo.update({ where: { id: p.id }, data: { hash: h } });
    }
    if (h !== "-") known.push(h);
  }
  return nearest(hash, known);
}
