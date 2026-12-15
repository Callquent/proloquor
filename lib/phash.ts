import sharp from "sharp";

// Détection des doublons : empreinte perceptuelle « dHash » sur 64 bits (comparaison de la luminosité de pixels voisins
// sur une miniature 9x8). Une même photo redimensionnée ou recompressée donne une empreinte (quasi) identique.
// Distance de Hamming sur 64 bits : 0 = identiques, 0 à 6 = même photo réduite ou recompressée, 25 et plus = photos différentes.
// DUPLICATE_MAX_DISTANCE : distance maximale pour parler de doublon (défaut 8) ; une valeur négative désactive le contrôle.
const fromEnv = Number(process.env.DUPLICATE_MAX_DISTANCE);
export const MAX_DISTANCE = process.env.DUPLICATE_MAX_DISTANCE && Number.isFinite(fromEnv) ? fromEnv : 8;
export const duplicatesEnabled = () => MAX_DISTANCE >= 0;

const hex32 = (n: number) => (n >>> 0).toString(16).padStart(8, "0");

// Retourne 16 caractères hexadécimaux, ou null si l'image est quasi uniforme (noire, blanche...) : toutes les images
// unies auraient la même empreinte et passeraient à tort pour des doublons.
export async function dHash(input: Buffer): Promise<string | null> {
  try {
    const { data, info } = await sharp(input)
      .flatten({ background: "#808080" })
      .resize(9, 8, { fit: "fill" })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const ch = info.channels;
    let hi = 0;
    let lo = 0;
    let flat = 0;
    for (let i = 0; i < 64; i++) {
      const y = i >> 3;
      const x = i & 7;
      const left = data[(y * 9 + x) * ch];
      const right = data[(y * 9 + x + 1) * ch];
      const bit = left > right ? 1 : 0;
      if (i < 32) hi = (hi << 1) | bit;
      else lo = (lo << 1) | bit;
      if (Math.abs(left - right) <= 1) flat++;
    }
    return flat > 56 ? null : hex32(hi) + hex32(lo);
  } catch {
    return null;
  }
}

function popcount(n: number): number {
  n = n - ((n >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

export function distance(a: string, b: string): number {
  return (
    popcount(parseInt(a.slice(0, 8), 16) ^ parseInt(b.slice(0, 8), 16)) +
    popcount(parseInt(a.slice(8), 16) ^ parseInt(b.slice(8), 16))
  );
}

// Plus petite distance parmi les empreintes connues, si elle est dans la limite ; sinon null
export function nearest(hash: string, known: string[]): number | null {
  let best: number | null = null;
  for (const k of known) {
    const d = distance(hash, k);
    if (d <= MAX_DISTANCE && (best === null || d < best)) best = d;
  }
  return best;
}
