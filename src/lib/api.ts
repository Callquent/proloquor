export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const url = (path: string) => `${BASE}${path}`;

export type PhotoSize = "thumb" | "display" | "original";

// La version (nom de fichier) dans l'URL permet un cache navigateur illimité :
// une photo pivotée change de version, donc d'URL.
export const photoUrl = (id: number, version: string, size: PhotoSize = "display") =>
  url(`/api/photos/${id}/file?v=${version}&size=${size}`);

export async function jfetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url(path), init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "Une erreur est survenue.");
  }
  return res.json();
}
