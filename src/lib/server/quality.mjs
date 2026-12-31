// Contrôle de la qualité d'une photo (flou, trop sombre, trop claire) par un réseau de neurones local (models/quality.onnx),
// exécuté avec onnxruntime. Rien n'est téléchargé.
//
// Entrée du réseau : [1, 3, H, W], photo RGB réduite pour que son PETIT côté vaille QUALITY_IMAGE_SIZE px (sans recadrage,
// sans déformation, sans agrandissement), valeurs divisées par 255 (entre 0 et 1). La normalisation ImageNet est faite
// DANS le modèle (quality.py) : ne surtout pas la refaire ici, le réseau recevrait des valeurs fausses.
// QUALITY_IMAGE_SIZE doit valoir le --size de l'entraînement (quality.py : 256 par défaut) : le flou se juge à cette échelle.
// Sortie : 3 probabilités entre 0 et 1, dans l'ordre QUALITY_CLASSES (flou, sombre, claire).
// Ce module est partagé par l'application et par l'outil « npm run score ».
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const MODEL_PATH =
  process.env.QUALITY_MODEL_PATH || path.resolve(/* turbopackIgnore: true */ process.cwd(), "models", "quality.onnx");

// Ordre des 3 sorties du réseau
export const QUALITY_CLASSES = ["flou", "sombre", "claire"];

export const DEFAULT_THRESHOLD = 0.5;
export const DEFAULT_IMAGE_SIZE = 224;

function numberFromEnv(value, fallback) {
  return value !== undefined && value !== "" && !Number.isNaN(Number(value)) ? Number(value) : fallback;
}

// Probabilité à partir de laquelle une photo est écartée, pour chaque défaut. 0 désactive le contrôle correspondant.
export function thresholdsFromEnv(env = process.env) {
  return {
    flou: numberFromEnv(env.QUALITY_BLUR_THRESHOLD, DEFAULT_THRESHOLD),
    sombre: numberFromEnv(env.QUALITY_DARK_THRESHOLD, DEFAULT_THRESHOLD),
    claire: numberFromEnv(env.QUALITY_BRIGHT_THRESHOLD, DEFAULT_THRESHOLD),
  };
}

export function imageSizeFromEnv(env = process.env) {
  const n = numberFromEnv(env.QUALITY_IMAGE_SIZE, DEFAULT_IMAGE_SIZE);
  return Number.isInteger(n) && n >= 32 ? n : DEFAULT_IMAGE_SIZE;
}

export function qualityEnabled(thresholds = thresholdsFromEnv()) {
  return Object.values(thresholds).some((t) => t > 0);
}

let loading = null;
function load() {
  if (!loading) {
    loading = (async () => {
      let size = 0;
      try {
        size = (await fs.stat(MODEL_PATH)).size;
      } catch {
        throw new Error(`fichier absent : ${MODEL_PATH}`);
      }
      if (size < 20 * 1024) throw new Error(`fichier incomplet : ${MODEL_PATH}`);
      const mod = await import("onnxruntime-node");
      const ort = mod.default ?? mod;
      const session = await ort.InferenceSession.create(MODEL_PATH, { executionProviders: ["cpu"] });
      return { ort, session };
    })();
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

// Charge le modèle en arrière-plan au démarrage du serveur
export function warmUpQuality() {
  load()
    .then(() => console.log("[diaporama] Modèle de qualité des photos chargé (local)."))
    .catch((e) => console.warn(`[diaporama] Contrôle de la qualité indisponible : ${e instanceof Error ? e.message : e}`));
}

// Tenseur d'entrée du réseau : { x: Float32Array (CHW, valeurs de 0 à 1), w, h }
export async function preprocessQuality(input, size = imageSizeFromEnv()) {
  const { data, info } = await sharp(input)
    .flatten({ background: "#808080" }) // la transparence ne compte ni comme noir ni comme blanc
    .resize({ width: size, height: size, fit: "outside", withoutEnlargement: true }) // petit côté = size, jamais agrandi
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: ch } = info;
  const plane = w * h;
  const x = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) x[c * plane + i] = data[i * ch + c] / 255;
  }
  return { x, w, h };
}

// Estime la qualité d'une photo.
// -> { ok: true, flou, sombre, claire }   probabilités entre 0 et 1
// -> { ok: false, error }                 modèle indisponible ou erreur de calcul
export async function measureQuality(input) {
  let model;
  try {
    model = await load();
  } catch (e) {
    return { ok: false, error: `modèle indisponible : ${e instanceof Error ? e.message : e}` };
  }
  try {
    const { x, w, h } = await preprocessQuality(input);
    const { ort, session } = model;
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, h, w]) });
    const p = out[session.outputNames[0]].data;
    return { ok: true, flou: p[0], sombre: p[1], claire: p[2] };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "erreur de calcul" };
  }
}

// Défaut retenu pour écarter la photo, ou null. Si plusieurs défauts dépassent le seuil, le plus grave l'emporte :
// une photo très sombre ou très claire paraît aussi « floue » au réseau, on la signale donc d'abord comme sombre / claire.
export function judgeQuality(m, thresholds = thresholdsFromEnv()) {
  if (!m || !m.ok) return null;
  for (const reason of ["sombre", "claire", "flou"]) {
    const t = thresholds[reason];
    if (t > 0 && m[reason] >= t) return { reason: reason === "flou" ? "floue" : reason, score: m[reason] };
  }
  return null;
}
