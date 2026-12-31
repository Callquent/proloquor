// Affiche l'estimation de qualité de photos par le réseau de neurones (models/quality.onnx), pour régler les seuils.
// Usage : npm run score -- photo1.jpg photo2.jpg ...
// Chaque colonne est une probabilité entre 0 et 1. Une photo est écartée si une probabilité atteint son seuil :
// QUALITY_BLUR_THRESHOLD, QUALITY_DARK_THRESHOLD, QUALITY_BRIGHT_THRESHOLD (0,5 par défaut, 0 désactive le contrôle).
import fs from "node:fs";
import path from "node:path";
import { measureQuality, judgeQuality, thresholdsFromEnv, imageSizeFromEnv } from "../src/lib/server/quality.mjs";

const files = process.argv.slice(2);
if (!files.length) {
  console.log("Usage : npm run score -- photo1.jpg photo2.jpg ...");
  process.exit(1);
}
const t = thresholdsFromEnv();
const fmt = (v) => (v > 0 ? String(v) : "désactivé");
console.log(`Seuils : flou ${fmt(t.flou)}, sombre ${fmt(t.sombre)}, claire ${fmt(t.claire)} — petit côté de la photo réduit à ${imageSizeFromEnv()} px\n`);
console.log("  flou  sombre  claire  verdict        fichier");
let failed = false;
for (const f of files) {
  try {
    const m = await measureQuality(fs.readFileSync(f));
    if (!m.ok) {
      console.log(`  erreur : ${path.basename(f)} (${m.error})`);
      failed = true;
      continue;
    }
    const verdict = judgeQuality(m, t);
    const label = verdict ? `ÉCARTÉE (${verdict.reason})` : "retenue";
    const col = (v) => v.toFixed(2).padStart(6);
    console.log(`${col(m.flou)} ${col(m.sombre)}  ${col(m.claire)}  ${label.padEnd(14)} ${path.basename(f)}`);
  } catch (e) {
    console.log(`  erreur : ${path.basename(f)} (${e.message})`);
    failed = true;
  }
}
if (failed) process.exitCode = 1;
