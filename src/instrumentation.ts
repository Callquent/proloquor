// Au démarrage du serveur, charge les modèles locaux (détection du sens et qualité des photos : flou, sombre, clair)
// pour que la première importation ne soit pas ralentie. Rien n'est téléchargé.
// Un échec ici (module natif introuvable, par exemple) ne doit pas empêcher le serveur de démarrer.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { warmUp } = await import("@/lib/server/orientation");
    warmUp();
    const { warmUpQuality } = await import("./lib/server/quality.mjs");
    warmUpQuality();
  } catch (e) {
    console.error(
      "[diaporama] Préchargement du modèle ignoré :",
      e instanceof Error ? e.message : e,
      "\n[diaporama] Lancez « npm run check » pour diagnostiquer les modules natifs (sharp, onnxruntime-node) et le modèle."
    );
  }
}
