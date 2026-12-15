"""Réduit orientation.onnx en stockant les poids sur 8 bits (quantification par canal), sans changer le calcul.

Chaque gros poids float32 est remplacé par un tenseur int8 + une échelle par canal, suivis d'un nœud
DequantizeLinear. Au chargement, onnxruntime recalcule les poids en float32 : le modèle s'exécute comme
avant, seul le fichier est 3 à 4 fois plus petit.

Usage : python shrink_model.py orientation_fp32.onnx orientation.onnx
"""
import sys
import hashlib
import numpy as np
import onnx
from onnx import helper, numpy_helper, TensorProto

import os
ORIGIN = "https://github.com/duartebarbosadev/deep-image-orientation-detection/releases/tag/v2"
MIN_ELEMENTS = int(os.environ.get('MIN_ELEMENTS', 20000))   # les petits poids (plus sensibles) restent en float32

def main(src, dst):
    m = onnx.load(src)
    g = m.graph
    inits = {i.name: i for i in g.initializer}

    # axe des canaux de sortie pour chaque poids, selon l'opérateur qui l'utilise
    axis_of, conflicts = {}, set()
    def want(name, axis):
        if name in inits and name not in conflicts:
            if name in axis_of and axis_of[name] != axis:
                conflicts.add(name)
            axis_of[name] = axis
    for n in g.node:
        if n.op_type == "Conv":
            want(n.input[1], 0)
        elif n.op_type == "Gemm":
            trans_b = next((a.i for a in n.attribute if a.name == "transB"), 0)
            want(n.input[1], 0 if trans_b else 1)
        elif n.op_type == "MatMul":
            w = inits.get(n.input[1])
            if w is not None and len(w.dims) >= 2:
                want(n.input[1], len(w.dims) - 1)

    new_inits, dq_nodes, done = [], [], 0
    for name, axis in axis_of.items():
        if name in conflicts:
            continue
        t = inits[name]
        if t.data_type != TensorProto.FLOAT:
            continue
        w = numpy_helper.to_array(t)
        if w.size < MIN_ELEMENTS:
            continue
        reduce_axes = tuple(i for i in range(w.ndim) if i != axis)
        scale = np.abs(w).max(axis=reduce_axes, keepdims=True) / 127.0
        scale = np.where(scale == 0, 1.0, scale).astype(np.float32)
        q = np.clip(np.round(w / scale), -127, 127).astype(np.int8)
        new_inits.append(numpy_helper.from_array(q, name + "_q8"))
        new_inits.append(numpy_helper.from_array(scale.reshape(-1), name + "_scale"))
        dq_nodes.append(helper.make_node("DequantizeLinear", [name + "_q8", name + "_scale"], [name],
                                         axis=axis, name=name + "_dq"))
        done += 1
        inits.pop(name)

    kept = [i for i in g.initializer if i.name in inits]
    del g.initializer[:]
    g.initializer.extend(kept + new_inits)
    nodes = list(g.node)
    del g.node[:]
    g.node.extend(dq_nodes + nodes)          # les DequantizeLinear ne dépendent que de constantes : en tête

    # DequantizeLinear par canal demande l'opset 13 minimum
    for op in m.opset_import:
        if op.domain in ("", "ai.onnx") and op.version < 13:
            op.version = 13
    # L'origine voyage avec le fichier : visible dans Netron, onnxruntime, etc.
    m.doc_string = ("Détection du sens d'une photo (0°, 90°, 180°, 270°). Version réduite de « deep-image-orientation-detection » "
                    "(v2, EfficientNetV2-S, licence MIT) : poids stockés sur 8 bits, calcul inchangé. " + ORIGIN)
    infos = {"source": ORIGIN, "license": "MIT",
             "original_sha256": hashlib.sha256(open(src, "rb").read()).hexdigest(),
             "modification": "poids float32 stockés en int8 par canal (DequantizeLinear), voir models/shrink_model.py"}
    del m.metadata_props[:]
    for k, v in infos.items():
        e = m.metadata_props.add(); e.key = k; e.value = v
    onnx.checker.check_model(m)
    onnx.save(m, dst)
    print(f"{done} poids quantifiés sur 8 bits")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
