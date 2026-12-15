import fsp from "fs/promises";
import path from "path";
import sharp from "sharp";
import type { InferenceSession } from "onnxruntime-node";

// Modèle fourni avec l'application (models/orientation.onnx) et exécuté en local.
// Modèle entraîné avec orientation.py (CNN PyTorch). Contrat du modèle :
//   entrée  : float32 [N, 3, S, S], RGB dans [0, 1], image redimensionnée directement en S x S (pas de recadrage).
//             La normalisation ImageNet est INTÉGRÉE au modèle : ne pas la refaire ici.
//   sortie  : float32 [N, 4] = probabilités (softmax intégré) ; classe k = image tournée de k*90° antihoraire.
// Aucun téléchargement : s'il manque, la détection du sens est simplement indisponible.
export const MODEL_PATH =
  process.env.ORIENTATION_MODEL_PATH || path.resolve(/* turbopackIgnore: true */ process.cwd(), "models", "orientation.onnx");
const MIN_MODEL_BYTES = Number(process.env.ORIENTATION_MIN_MODEL_BYTES) || 50 * 1024; // un fichier plus petit est considéré comme tronqué

// On ne tourne une photo que si le modèle est assez sûr de lui (0 à 1)
const MIN_CONFIDENCE = Number(process.env.ORIENTATION_MIN_CONFIDENCE) || 0.6;

// Classe prédite k (image tournée de k*90° antihoraire) -> rotation HORAIRE à appliquer pour la redresser
const CLASS_TO_ANGLE = [0, 90, 180, 270] as const;

export type Detection =
  | { ok: true; angle: 0 | 90 | 180 | 270; confidence: number }
  | { ok: false; error: string; fatal: boolean };

const describe = (e: unknown) => (e instanceof Error ? e.message : "erreur inconnue");

async function checkModelFile() {
  let size = 0;
  try {
    size = (await fsp.stat(MODEL_PATH)).size;
  } catch {
    throw new Error(`fichier absent : ${MODEL_PATH}`);
  }
  if (size < MIN_MODEL_BYTES) throw new Error(`fichier incomplet : ${MODEL_PATH}`);
}

type Ort = typeof import("onnxruntime-node");
type Loaded = { ort: Ort; session: InferenceSession };

let loading: Promise<Loaded> | null = null;
let inputSize = Number(process.env.ORIENTATION_IMAGE_SIZE) || 0;

function sizeFromSession(session: InferenceSession): number | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const meta = (session as any).inputMetadata;
    const first = Array.isArray(meta) ? meta[0] : meta?.[session.inputNames[0]];
    const dim = first?.shape?.[2];
    return typeof dim === "number" && dim > 0 ? dim : null;
  } catch {
    return null;
  }
}

function load(): Promise<Loaded> {
  if (!loading) {
    loading = (async () => {
      await checkModelFile();
      const mod = await import("onnxruntime-node");
      const ort = ((mod as unknown as { default?: Ort }).default ?? mod) as Ort;
      const session = await ort.InferenceSession.create(MODEL_PATH, { executionProviders: ["cpu"] });
      if (!inputSize) inputSize = sizeFromSession(session) ?? 224;
      return { ort, session };
    })();
    loading.catch(() => {
      loading = null; // on réessaiera à la prochaine importation
    });
  }
  return loading;
}

// Charge le modèle en arrière-plan au démarrage du serveur (voir instrumentation.ts)
export function warmUp() {
  load()
    .then(() => console.log("[diaporama] Modèle d'orientation chargé (local)."))
    .catch((e) => console.warn(`[diaporama] Détection du sens indisponible : ${describe(e)}`));
}

// Même prétraitement que l'entraînement (orientation.py) : redimensionner directement en S x S (sans recadrage),
// RGB, valeurs dans [0, 1], format CHW. La normalisation est faite par le modèle lui-même.
export async function preprocessForModel(input: Buffer, size: number): Promise<Float32Array> {
  const { data, info } = await sharp(input)
    .flatten({ background: "#ffffff" })
    .resize(size, size, { fit: "fill" })
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const n = size * size;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      out[c * n + i] = data[i * info.channels + Math.min(c, info.channels - 1)] / 255;
    }
  }
  return out;
}

async function infer(buffer: Buffer): Promise<number[]> {
  const { ort, session } = await load();
  for (let attempt = 0; attempt < 2; attempt++) {
    const size = inputSize;
    const tensor = new ort.Tensor("float32", await preprocessForModel(buffer, size), [1, 3, size, size]);
    try {
      const out = await session.run({ [session.inputNames[0]]: tensor });
      return Array.from(out[session.outputNames[0]].data as Float32Array);
    } catch (e) {
      // Si le modèle attend une autre taille, onnxruntime l'indique : on s'y adapte une fois
      const m = describe(e).match(/index:\s*2\s+Got:\s*\d+\s+Expected:\s*(\d+)/);
      if (attempt === 0 && m && Number(m[1]) !== size) {
        inputSize = Number(m[1]);
        continue;
      }
      throw e;
    }
  }
  throw new Error("inférence impossible");
}

// Après un échec, on ne réessaie pas à chaque photo pendant une minute
let failure: { at: number; message: string } | null = null;

export async function detectRotation(input: Buffer): Promise<Detection> {
  if (failure && Date.now() - failure.at < 60_000) {
    return { ok: false, fatal: true, error: failure.message };
  }
  try {
    await load();
    failure = null;
  } catch (e) {
    failure = { at: Date.now(), message: `modèle indisponible : ${describe(e)}` };
    return { ok: false, fatal: true, error: failure.message };
  }
  try {
    const probs = await infer(input); // déjà des probabilités (softmax intégré au modèle)
    const best = probs.indexOf(Math.max(...probs));
    const confidence = probs[best];
    if (best === 0 || best >= CLASS_TO_ANGLE.length || confidence < MIN_CONFIDENCE) {
      return { ok: true, angle: 0, confidence };
    }
    return { ok: true, angle: CLASS_TO_ANGLE[best], confidence };
  } catch (e) {
    return { ok: false, fatal: false, error: describe(e) };
  }
}
