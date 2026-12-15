"""Extrait des carrés de 96×96 (niveaux de gris) de photos NETTES, à l'échelle de travail de l'application."""
import glob, os, random, sys, time
RAW = os.environ.get("RAW_DIR", "/tmp/train/raw")                       # dossier des photos téléchargées
USER = os.environ.get("USER_PHOTOS", "/tmp/user_test/test/DSC*.JPG")     # vos propres photos nettes (facultatif)
import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage as ndi

WORK_LONG = 512          # côté long de la photo à l'échelle de travail
rng = np.random.default_rng(0); random.seed(0)

def gray(path, long_side=None):
    im = ImageOps.exif_transpose(Image.open(path)).convert("L")
    s = (long_side or 10**9) / max(im.size)
    if s < 1: im = im.resize((round(im.width*s), round(im.height*s)), Image.LANCZOS)
    return np.asarray(im, np.uint8)

def crops_of(g, k, tries=60):
    H, W = g.shape; out = []
    if H < 96 or W < 96: return out
    for _ in range(tries):
        if len(out) >= k: break
        y = int(rng.integers(0, H-95)); x = int(rng.integers(0, W-95))
        c = g[y:y+96, x:x+96]
        cen = c[24:72, 24:72].astype(np.float32)
        gx, gy = ndi.sobel(cen, axis=1), ndi.sobel(cen, axis=0)
        if cen.std() > 10 and np.hypot(gx, gy).mean() > 12:      # on écarte les zones plates (ciel, mur uni) : elles ne montrent pas le flou
            out.append(c)
    return out

def collect(paths, k, long_side=None):
    arr, ids = [], []
    for p in paths:
        try: g = gray(p, long_side)
        except Exception: continue
        for c in crops_of(g, k): arr.append(c); ids.append(len(ids) and ids[-1] + 0)
    return arr

name = sys.argv[1]
t = time.time(); crops = []; src = []
def add(paths, k, long_side=None, tag=""):
    for p in paths:
        try: g = gray(p, long_side)
        except Exception: continue
        for c in crops_of(g, k):
            crops.append(c); src.append(tag + ":" + os.path.relpath(p, RAW))
if name == "imagenette":
    ps = sorted(glob.glob(f"{RAW}/imagenette160/**/*.JPEG", recursive=True) + glob.glob(f"{RAW}/imagenette160/**/*.jpg", recursive=True))
    random.shuffle(ps); add(ps[:6000], 4, None, "imn")
elif name == "caltech":
    ps = sorted(glob.glob(f"{RAW}/caltech101/**/*.jpg", recursive=True)); random.shuffle(ps); add(ps[:4000], 4, None, "cal")
elif name == "coco":
    ps = sorted(glob.glob(f"{RAW}/coco128/**/*.jpg", recursive=True)); add(ps, 16, WORK_LONG, "coco")
elif name == "user":     # photos d'appareil de l'utilisateur : une sur deux pour l'entraînement (les autres servent de test)
    ps = sorted(glob.glob(USER)); add(ps[0::2], 30, WORK_LONG, "user")
np.savez_compressed(f"src_{name}.npz", crops=np.stack(crops), src=np.array(src))
print(f"{name:11} {len(crops):6d} carrés issus de {len(set(src))} photos en {time.time()-t:.0f}s", flush=True)
