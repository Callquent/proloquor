# Entraînement du réseau de détection du flou

Scripts utilisés pour créer `models/blur.onnx`. Ils nécessitent Python 3.12 avec `numpy scipy pillow keras jax onnx`
(Keras avec le moteur JAX, sur processeur : 20 minutes d'entraînement suffisent).

1. **Photos nettes** : télécharger et extraire dans un dossier `RAW_DIR` (par défaut `/tmp/train/raw`) les jeux
   `imagenette160`, `caltech101` et `coco128` de https://github.com/ultralytics/assets/releases/tag/v0.0.0
   (un sous-dossier par jeu). Facultatif : `USER_PHOTOS="chemin/vers/vos/photos/*.JPG"` ajoute vos propres photos nettes.
2. `python prep_src.py imagenette && python prep_src.py caltech && python prep_src.py coco && python prep_src.py user`
   extrait des carrés de 96×96 contenant des détails.
3. `python gen_samples.py` fabrique les exemples : une version nette et deux versions floutées (force connue de 0,3 à 4 px).
4. `TOTAL_STEPS=2400 python train_blur.py` entraîne (reprend là où il s'est arrêté si on le relance).
5. `python export_onnx.py blur_ckpt.keras blur.onnx`, puis copier `blur.onnx` dans `models/`.

Pour améliorer le modèle : ajouter des photos nettes variées (étape 1) et/ou augmenter `TOTAL_STEPS`.
