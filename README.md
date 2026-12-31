<p align="center"><img src="public/logo.svg" width="96" alt="Logo Proloquor (Photos)"></p>

# Proloquor (Photos)

**Des albums et des diaporamas de vos photos.**

## Fonctionnalités

- Albums, import et légendes.
- Diaporama plein écran.
- Export ZIP, PowerPoint ou OpenDocument.

## Aperçu

*Captures réalisées avec des données de démonstration.*

### Mes albums

![Mes albums](docs/captures/accueil.png)

### Contenu d’un album

![Contenu d’un album](docs/captures/album.png)

### Sur téléphone

<p align="center"><img src="docs/captures/mobile.png" width="300" alt="Proloquor (Photos) sur téléphone"></p>

## Démarrage

```bash
npm install
npm run dev
```

| Commande | Action |
| --- | --- |
| `npm run dev` | `prisma db push && next dev` |
| `npm run build` | `prisma generate && next build` |
| `npm run start` | `prisma db push && next start` |
| `npm run db:push` | `prisma db push` |
| `npm run postinstall` | `prisma generate` |
| `npm run check` | `node scripts/check-native.mjs` |
| `npm run score` | `node scripts/score.mjs` |

## Documentation technique

Next.js 16.4.6 + Prisma + SQLite. Albums, import de photos, légendes, diaporama plein écran, export ZIP / PowerPoint / OpenDocument.

**Tout fonctionne en local** : aucun service externe, aucun téléchargement à l'exécution.

### Lancer
    npm install
    npm run dev

`npm run check` vérifie que `sharp`, `onnxruntime-node` et le modèle fonctionnent sur la machine.
Le fichier `.npmrc` empêche `onnxruntime-node` de télécharger des composants optionnels (GPU) pendant `npm install`.

### Données
Dossier `data/` : base SQLite (`data/app.db`), photos (`data/uploads/`), miniatures (`data/cache/`, reconstructible).
Sauvegarder `data/` suffit à tout sauvegarder.

### Ce qui est contrôlé à l'import
| Contrôle | Règle |
|---|---|
| Sens | Redressement d'après l'EXIF, sinon détection par un modèle local (voir ci-dessous). Rotation manuelle ↺ ↻ possible. |
| Floue / trop sombre / trop claire | Probabilité estimée par un réseau de neurones local ≥ 0,5 pour chacun de ces trois défauts (voir ci-dessous). |

Une photo qui échoue à l'un de ces contrôles **est importée mais écartée du diaporama** : elle reste visible dans l'album,
grisée, avec sa raison, et un bouton « Remettre dans le diaporama ». À l'inverse, « Retirer du diaporama » écarte à la main
n'importe quelle photo. Seuls les fichiers de format non pris en charge, de plus de 25 Mo ou illisibles ne sont pas importés.

Le diaporama et les exports (ZIP, PowerPoint, OpenDocument) ne contiennent que les photos du diaporama.

#### Contrôle de la qualité (réseau de neurones local)
`models/quality.onnx` (entraîné avec `quality.py`, MobileNetV3-small, 6,1 Mo) juge la photo entière en une seule passe : il prend
l'image RGB réduite pour que son petit côté vaille 224 px (valeurs de 0 à 1, la normalisation ImageNet est faite dans le modèle)
et renvoie **trois probabilités** entre 0 et 1, dans l'ordre
**flou, trop sombre, trop claire**. Une photo est écartée dès qu'une probabilité atteint son seuil (0,5 par défaut).
Si plusieurs défauts dépassent le seuil, le plus grave l'emporte (sombre, puis claire, puis floue), car une photo très sombre
ou très claire paraît aussi floue au réseau.

Réglages (variables d'environnement, `0` désactive le contrôle concerné) :
`QUALITY_BLUR_THRESHOLD`, `QUALITY_DARK_THRESHOLD`, `QUALITY_BRIGHT_THRESHOLD`, `QUALITY_IMAGE_SIZE` (petit côté, 224 par défaut ;
à régler sur le `--size` de l'entraînement de `quality.py`),
`QUALITY_MODEL_PATH`. Pour voir les trois probabilités de vos photos et régler les seuils :

    npm run score -- photo1.jpg photo2.jpg

L'ancien filtre de flou (`blur.onnx`, médiane du flou en pixels sur des carrés de 48 px) est remplacé : ses scripts d'entraînement
restent dans `training/blur/` à titre d'archive.

#### Détection du sens (modèle local)
Les photos avec une orientation EXIF (téléphones, appareils photo) sont redressées sans modèle, avec `sharp`.
Pour celles qui n'en ont pas, seule l'analyse du contenu permet de deviner le sens : `models/orientation.onnx`
est une version réduite du modèle open source [deep-image-orientation-detection](https://github.com/duartebarbosadev/deep-image-orientation-detection)
(v2, EfficientNetV2-S, licence MIT). Son origine est citée dans le fichier lui-même, dans `models/README.md` et dans
`models/LICENSE-orientation-model.txt`. Il est fourni avec le projet et exécuté par onnxruntime.
Il est réduit à **22,7 Mo** (poids stockés sur 8 bits) au lieu de 80,6 Mo, sans perte mesurée sur les décisions de l'application.
**Il n'est jamais téléchargé** : s'il manque, la détection est simplement désactivée et un message l'indique après l'import.
Il est chargé au démarrage du serveur (`src/instrumentation.ts`).

Pourquoi pas une règle écrite à la main (ciel en haut, sol en bas, etc.) : mesurée sur 25 photos × 4 sens, une telle règle
ne trouve le bon sens que dans 36 % des cas (le hasard donne 25 %) et retourne à tort 16 photos déjà droites sur 25.
Le modèle trouve 84 % des cas et ne retourne à tort que 2 photos droites sur 25.

Une photo n'est tournée que si le modèle est sûr à 60 % ou plus (`ORIENTATION_MIN_CONFIDENCE`).
Pour s'en passer : supprimer `models/orientation.onnx` (le redressement EXIF et les boutons ↺ ↻ restent disponibles).
Autre emplacement : `ORIENTATION_MODEL_PATH`.

### Variables d'environnement
`DATABASE_URL`, `DATA_DIR`, `BASE_PATH`, `STANDALONE` (voir `.env` et `next.config.mjs`),
`QUALITY_BLUR_THRESHOLD`, `QUALITY_DARK_THRESHOLD`, `QUALITY_BRIGHT_THRESHOLD`, `QUALITY_IMAGE_SIZE`, `QUALITY_MODEL_PATH`, `ORIENTATION_MIN_CONFIDENCE`, `ORIENTATION_MODEL_PATH`, `ORIENTATION_IMAGE_SIZE`.

En mode standalone, le dossier `models/` est copié avec le serveur ; il doit rester à côté de `server.js`.

### Chargement des photos
- Miniatures (640 px) pour les albums et versions 2200 px pour le diaporama, en WebP, générées à la première demande.
- Les URLs d'images contiennent la version de la photo : le navigateur les garde sans les retélécharger.
- Import : 3 photos en parallèle, barre de progression, un nouvel essai automatique en cas d'échec.

### Export
Bouton « Exporter » dans un album :
- **ZIP** : photos d'origine, numérotées dans l'ordre de l'album (`001 - légende.jpg`), en flux.
- **PowerPoint (.pptx)** et **OpenDocument (.odp)** : une photo par diapositive 16:9 sur fond sombre, légende en bas.
  JPEG 1920 px max. Limite de 300 photos par présentation.

### Dépannage
`npm run check` indique ce qui ne se charge pas. Sous Windows : Visual C++ Redistributable x64, réinstallation de
`node_modules`, projet hors d'un dossier OneDrive.

### Logo
Pictogramme simple (cadre, montagne, soleil), d'une seule couleur, dans `public/` (servi à la racine du site, derrière
`BASE_PATH` s'il est défini) :
| Fichier | Usage |
|---|---|
| `logo.svg` | Pictogramme bleu clair `#5b9bc4`, pour fond sombre (celui de l'application) |
| `logo-fond-clair.svg` | Même pictogramme en bleu plus foncé `#437ea6`, pour fond clair |
| `logo-512.png` | Version PNG 512 × 512, fond transparent |
| `favicon.ico` | Favicon 16, 32 et 48 px |

Pour changer la couleur, modifier l'attribut `stroke` et les deux `fill` dans le SVG.
En mode standalone, copier aussi `public/` et `.next/static` à côté de `server.js`.
