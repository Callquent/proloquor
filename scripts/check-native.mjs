// Vérifie que les modules natifs et les deux modèles locaux fonctionnent sur cette machine.
// Usage : npm run check
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

console.log(`Node ${process.version} — ${process.platform}-${process.arch}\n`);

let failed = false;
const loaded = {};
for (const name of ["sharp", "onnxruntime-node"]) {
  try {
    const mod = require(name);
    loaded[name] = mod;
    const detail = name === "sharp" ? ` (libvips ${mod.versions?.vips ?? "?"})` : "";
    console.log(`OK    ${name}${detail}`);
  } catch (e) {
    failed = true;
    const lines = String(e.message).split("\n").map((l) => l.trim()).filter(Boolean);
    console.log(`ÉCHEC ${name}`);
    lines.slice(0, 4).forEach((l) => console.log(`        ${l}`));
  }
}

// Les deux modèles sont des fichiers locaux, jamais téléchargés
const models = [
  { label: "sens des photos", env: "ORIENTATION_MODEL_PATH", file: "orientation.onnx", minBytes: 50 * 1024 },
  { label: "qualité (flou, sombre, clair)", env: "QUALITY_MODEL_PATH", file: "quality.onnx", minBytes: 20 * 1024 },
];
for (const m of models) {
  const modelPath = process.env[m.env] || path.resolve(process.cwd(), "models", m.file);
  try {
    const size = fs.statSync(modelPath).size;
    if (size < m.minBytes) throw new Error(`fichier incomplet (${size} octets)`);
    const kb = size >= 1e6 ? `${(size / 1e6).toFixed(1)} Mo` : `${Math.round(size / 1024)} Ko`;
    if (loaded["onnxruntime-node"]) {
      const session = await loaded["onnxruntime-node"].InferenceSession.create(modelPath, { executionProviders: ["cpu"] });
      console.log(`OK    modèle ${m.label} : ${m.file} (${kb}, entrée ${session.inputNames[0]})`);
    } else {
      console.log(`OK    modèle ${m.label} présent : ${m.file} (${kb}), non chargé car onnxruntime-node a échoué`);
    }
  } catch (e) {
    failed = true;
    console.log(`ÉCHEC modèle ${m.label} : ${e.code === "ENOENT" ? "fichier absent" : e.message}`);
    console.log(`        ${modelPath}`);
    console.log("        Le dossier models/ du projet doit contenir ce fichier (voir models/README.md).");
  }
}

if (!failed) {
  console.log("\nTout fonctionne. Si le serveur Next échoue quand même, essayez : npx next dev --webpack");
} else {
  console.log(`
Pistes (Windows) pour sharp / onnxruntime-node :
  1. Installer « Microsoft Visual C++ Redistributable » x64 : https://aka.ms/vs/17/release/vc_redist.x64.exe
  2. Supprimer node_modules puis relancer « npm install » (sans --omit=optional)
  3. Éviter un dossier synchronisé (OneDrive, Dropbox) et vérifier que l'antivirus n'a pas isolé une .dll
  4. Utiliser une version de Node récente (20.9 minimum)`);
  process.exitCode = 1;
}
