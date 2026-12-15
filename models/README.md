# Modèle de détection du sens des photos

Fichier : `orientation.onnx` (22723623 octets, ≈ 22,7 Mo), exécuté **en local** par onnxruntime. L'application ne le
télécharge jamais et n'appelle aucun service externe.

## Origine et réduction
- Modèle d'origine : « deep-image-orientation-detection » (EfficientNetV2-S), version v2, licence MIT
  https://github.com/duartebarbosadev/deep-image-orientation-detection/releases/tag/v2
  Fichier `orientation_model_v2_0.9882.onnx`, 80 578 424 octets, SHA-256
  `cffe911c1dff47fbfbbd90110aaab9c07134645c460d35b3ae8832079bea91ba`.
- Ce fichier est une **version réduite** : les gros poids sont stockés sur 8 bits (quantification par canal) au lieu de
  32, puis recalculés en float32 au chargement. Le calcul reste le même, le fichier est 3,5 fois plus petit.
  Script : `shrink_model.py` (`python shrink_model.py original.onnx orientation.onnx`, nécessite `onnx` et `numpy`).
- SHA-256 de ce fichier : `985fbd3fb60f10384dccc42282e413314de468a6d22add0fafe86e06f635e39a`
- Licence : MIT, voir `LICENSE-orientation-model.txt`.
- L'origine est aussi écrite **dans le fichier** (métadonnées ONNX : `source`, `license`, `original_sha256`, `modification`), visible par exemple dans Netron.

## Fidélité mesurée (25 photos × 4 sens = 100 cas, avec le seuil de confiance de 60 % de l'application)
| | Original | Réduit |
|---|---|---|
| Bonne rotation trouvée | 84 / 100 | 84 / 100 |
| Photos déjà droites tournées à tort | 2 / 25 | 2 / 25 |
| Décisions identiques à l'original (sans seuil) | — | 98 / 100 |

Entrée : image RGB 384 × 384 normalisée (ImageNet). Sortie : 4 classes (0°, 90° horaire, 180°, 90° antihoraire).
Autre emplacement : variable d'environnement `ORIENTATION_MODEL_PATH`.

# Modèle de qualité des photos (flou, trop sombre, trop claire)

Fichier : `quality.onnx` (6,1 Mo), exécuté **en local** par onnxruntime. Il remplace l'ancien `blur.onnx`.

- Entrée `input` : `[N, 3, H, W]`, photo RGB (dimensions libres) réduite pour que son petit côté vaille `QUALITY_IMAGE_SIZE`
  (224 par défaut ; sans recadrage ni agrandissement), valeurs divisées par 255 (entre 0 et 1). **La normalisation ImageNet
  est faite dans le modèle** : l'application ne doit pas la refaire.
- Sortie `probs` : `[N, 3]`, probabilités (sigmoïde) de **flou, trop sombre, trop claire**, dans cet ordre.
- Réseau : MobileNetV3-small (environ 1,5 million de paramètres), entraîné avec `quality.py --arch mobilenet`.
- Le fichier ne contient pas de métadonnées sur son entraînement : l'ordre des sorties et la normalisation ont été vérifiés
  sur des images de test (une image nette, floutée, assombrie, éclaircie).
