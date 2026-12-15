const basePath = process.env.BASE_PATH || "";
const standalone = ["1", "true"].includes(String(process.env.STANDALONE).toLowerCase());

/** @type {import('next').NextConfig} */
const nextConfig = {
  basePath,
  output: standalone ? "standalone" : undefined,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  // Modules natifs : chargés tels quels par Node, pas empaquetés
  serverExternalPackages: ["onnxruntime-node", "sharp", "pptxgenjs", "jszip", "archiver"],
  // Les binaires d'onnxruntime et le modèle sont chargés dynamiquement : on force leur copie en mode standalone
  outputFileTracingIncludes: {
    "/api/**/*": [
      "./node_modules/onnxruntime-node/bin/**/*",
      "./node_modules/onnxruntime-node/dist/**/*",
      "./models/**/*",
    ],
  },
};

export default nextConfig;
