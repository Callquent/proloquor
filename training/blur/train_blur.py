import os, sys, time, json, math
os.environ["KERAS_BACKEND"] = "jax"
import numpy as np, keras
from blur_model import build

TOTAL = int(os.environ.get("TOTAL_STEPS", 4000)); BUDGET = float(os.environ.get("BUDGET", 255)); BATCH = 256
LR_MAX, LR_MIN, WARM = 3e-3, 3e-5, 100
CK, STATE = "blur_ckpt.keras", "blur_state.json"
d = np.load("blur_samples.npz"); X, Y, isval = d["X"], d["y"], d["isval"]
tr, va = np.nonzero(~isval)[0], np.nonzero(isval)[0]
T = np.log1p(Y).astype(np.float32)                     # cible : log(1 + σ)

def norm(x):                                            # chaque carré : moyenne 0, écart-type 1 (indépendant de l'exposition)
    x = x.astype(np.float32); m = x.mean(axis=(1, 2), keepdims=True); s = x.std(axis=(1, 2), keepdims=True)
    return ((x - m) / (s + 2.0))[..., None]            # +2 : évite d'amplifier le bruit des carrés presque plats

def batch(rng):
    idx = rng.choice(tr, BATCH, replace=False); x = X[idx].astype(np.float32); k = rng.integers(0, 8, BATCH)
    for j in range(8):                                  # les 8 retournements / rotations du carré
        m = k == j
        if m.any():
            a = x[m]; a = np.rot90(a, j % 4, axes=(1, 2)); a = a[:, :, ::-1] if j >= 4 else a; x[m] = a
    mean = x.mean(axis=(1, 2), keepdims=True)
    c = rng.uniform(0.6, 1.4, (BATCH, 1, 1)); x = mean + c * (x - mean)       # contraste
    noise = np.where(rng.random(BATCH) < 0.7, rng.uniform(0, 4, BATCH), 0)[:, None, None]
    x = np.clip(x + rng.normal(0, 1, x.shape) * noise, 0, 255)              # bruit de capteur
    return norm(x), T[idx]

def lr_at(s):
    if s < WARM: return LR_MAX * (s + 1) / WARM
    return LR_MIN + 0.5 * (LR_MAX - LR_MIN) * (1 + math.cos(math.pi * min(1.0, (s - WARM) / max(1, TOTAL - WARM))))

def evaluate(model):
    p = model.predict(norm(X[va]), batch_size=1024, verbose=0)[:, 0]; sig_hat = np.expm1(np.maximum(p, 0)); sig = Y[va]
    mae = float(np.abs(p - T[va]).mean())
    sharp, blur = sig == 0, sig >= 0.8
    thr = 0.5                                           # seuil de décision « flou » sur σ estimé (px), pour juger la précision brute
    acc_sharp = float((sig_hat[sharp] < thr).mean()); acc_blur = float((sig_hat[blur] >= thr).mean())
    bins = [(0, 0), (0.3, 0.6), (0.6, 1.0), (1.0, 2.0), (2.0, 4.1)]; med = []
    for lo, hi in bins:
        m = (sig == 0) if hi == 0 else ((sig >= lo) & (sig < hi)); med.append(float(np.median(sig_hat[m])))
    return mae, acc_sharp, acc_blur, med

state = json.load(open(STATE)) if os.path.exists(STATE) else {"step": 0, "elapsed": 0.0}
if os.path.exists(CK): model = keras.saving.load_model(CK)
else:
    model = build(); model.compile(optimizer=keras.optimizers.AdamW(LR_MAX, weight_decay=1e-4), loss=keras.losses.Huber(delta=0.25))
print(f"{model.count_params():,} paramètres".replace(",", " ")) if state["step"] == 0 else None
rng = np.random.default_rng(state["step"] + 11); t0 = time.time(); step = state["step"]; ls = []
while step < TOTAL and time.time() - t0 < BUDGET:
    x, y = batch(rng); model.optimizer.learning_rate.assign(lr_at(step)); ls.append(float(model.train_on_batch(x, y))); step += 1
model.save(CK); state["step"] = step; state["elapsed"] += time.time() - t0; json.dump(state, open(STATE, "w"))
mae, a_s, a_b, med = evaluate(model)
print(f"pas {step}/{TOTAL} | perte {np.mean(ls[-100:]):.4f} | validation : erreur {mae:.3f} | nettes reconnues {100*a_s:.0f} % | floues (σ≥0,8) reconnues {100*a_b:.0f} %"
      f" | σ estimé médian par σ réel [0 | 0,3-0,6 | 0,6-1 | 1-2 | 2-4] = {' | '.join(f'{m:.2f}' for m in med)}"
      f" | {len(ls)/(time.time()-t0):.1f} pas/s | {state['elapsed']/60:.1f} min", flush=True)
