export type Photo = {
  id: number;
  caption: string;
  position: number;
  version: string;
  excluded: boolean;
  exclusionReason: string;
};
export type Album = {
  id: number;
  name: string;
  count: number;
  excludedCount: number;
  coverId: number | null;
  coverVersion: string | null;
};
export type AlbumDetail = { id: number; name: string; photos: Photo[] };
export type UploadResult = {
  added: number;
  rotated: number;
  excluded: { name: string; reason: string }[]; // importées mais écartées du diaporama
  rejected: { name: string; reason: string }[]; // non importées (format, taille, fichier illisible)
  duplicates: { name: string; reason: string }[]; // non importées : déjà dans l'album
  warnings: string[];
};
