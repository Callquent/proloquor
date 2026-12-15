import numpy as np, time, math
from scipy import ndimage as ndi
rng = np.random.default_rng(1)

def disk_kernel(r):
    n = int(math.ceil(r)) + 2; yy, xx = np.mgrid[-n:n+1, -n:n+1]
    k = np.clip(r + 0.5 - np.hypot(yy, xx), 0, 1); return k / k.sum()

def motion_kernel(L, ang):
    n = int(math.ceil(L / 2)) + 2; k = np.zeros((2*n+1, 2*n+1), np.float32)
    for t in np.linspace(-L/2, L/2, max(8, int(L*8))):
        x, y = n + t*math.cos(ang), n + t*math.sin(ang)
        x0, y0 = int(math.floor(x)), int(math.floor(y)); fx, fy = x - x0, y - y0
        for dy, dx, w in ((0,0,(1-fx)*(1-fy)), (0,1,fx*(1-fy)), (1,0,(1-fx)*fy), (1,1,fx*fy)): k[y0+dy, x0+dx] += w
    return k / k.sum()

def blur(img, sigma):
    f = img.astype(np.float32); kind = rng.choice(3, p=[0.5, 0.25, 0.25])
    if kind == 0: return ndi.gaussian_filter(f, sigma, mode="reflect")
    if kind == 1: return ndi.convolve(f, disk_kernel(max(0.8, 2*sigma)), mode="reflect")
    return ndi.convolve(f, motion_kernel(max(1.0, 3.46*sigma), rng.uniform(0, math.pi)), mode="reflect")

t = time.time(); X, Y, S = [], [], []
for name in ["imagenette", "caltech", "coco", "user"]:
    d = np.load(f"src_{name}.npz"); crops, src = d["crops"], d["src"]
    for c, s in zip(crops, src):
        oy, ox = rng.integers(16, 33, 2)                       # recadrage 48×48 loin des bords (le flou y est valide)
        X.append(c[oy:oy+48, ox:ox+48]); Y.append(0.0); S.append(s)           # version nette
        for _ in range(2):                                      # deux versions floutées, forces indépendantes (log-uniforme 0,3 à 4 px)
            sg = float(np.exp(rng.uniform(math.log(0.3), math.log(4.0))))
            b = np.clip(np.rint(blur(c, sg)), 0, 255).astype(np.uint8)
            X.append(b[oy:oy+48, ox:ox+48]); Y.append(sg); S.append(s)
    print(f"{name:11} fait ({len(X)} exemples, {time.time()-t:.0f}s)", flush=True)
X = np.stack(X); Y = np.array(Y, np.float32); S = np.array(S)
uniq = sorted(set(S.tolist())); val_src = set(u for u in uniq if (hash(u) % 100) < 8)          # ~8 % des photos réservées à la validation
isval = np.array([s in val_src for s in S.tolist()])
np.savez("blur_samples.npz", X=X, y=Y, isval=isval)
print(f"{len(X)} exemples : {int((~isval).sum())} entraînement / {int(isval.sum())} validation ; {100*np.mean(Y==0):.0f} % nets ; σ médian des floutés {np.median(Y[Y>0]):.2f} px")
