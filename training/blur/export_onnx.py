"""Exporte le réseau de détection du flou (Keras) en ONNX, sans bibliothèque de conversion : on écrit le graphe à la main.
Chaque couple Conv + BatchNorm est fusionné en une seule convolution. Usage : python export_onnx.py blur_ckpt.keras blur.onnx"""
import os, sys
os.environ["KERAS_BACKEND"] = "jax"
import numpy as np, keras, onnx
from onnx import helper, numpy_helper, TensorProto

model = keras.saving.load_model(sys.argv[1])
nodes, inits = [], []
cur, idx = "input", 0
layers = model.layers
i = 0
def add_init(name, arr): inits.append(numpy_helper.from_array(np.asarray(arr, np.float32), name)); return name
while i < len(layers):
    l = layers[i]
    if isinstance(l, keras.layers.Conv2D):
        bn = layers[i + 1]; assert isinstance(bn, keras.layers.BatchNormalization)
        W = l.get_weights()[0]                                    # HWIO
        gamma, beta, mean, var = bn.get_weights(); s = gamma / np.sqrt(var + bn.epsilon)
        Wf = (W * s).transpose(3, 2, 0, 1)                        # OIHW, mise à l'échelle par canal de sortie
        bf = beta - mean * s
        w, b = add_init(f"W{idx}", Wf), add_init(f"B{idx}", bf)
        st = l.strides[0]
        nodes.append(helper.make_node("Conv", [cur, w, b], [f"c{idx}"], kernel_shape=[3, 3], strides=[st, st], auto_pad="SAME_UPPER"))
        nodes.append(helper.make_node("Relu", [f"c{idx}"], [f"r{idx}"])); cur = f"r{idx}"; idx += 1; i += 3   # Conv, BN, ReLU
    elif isinstance(l, keras.layers.Concatenate):
        nodes += [helper.make_node("GlobalAveragePool", [cur], ["gap"]), helper.make_node("GlobalMaxPool", [cur], ["gmp"]),
                  helper.make_node("Flatten", ["gap"], ["gapf"], axis=1), helper.make_node("Flatten", ["gmp"], ["gmpf"], axis=1),
                  helper.make_node("Concat", ["gapf", "gmpf"], ["feat"], axis=1)]; cur = "feat"; i += 1        # les couches GAP et GMP ont déjà été passées une à une
    elif isinstance(l, keras.layers.Dense):
        k, b = l.get_weights(); n = f"fc{idx}"; idx += 1
        nodes.append(helper.make_node("Gemm", [cur, add_init(n + "W", k), add_init(n + "B", b)], [n]))
        cur = n
        if l.activation.__name__ == "relu": nodes.append(helper.make_node("Relu", [n], [n + "r"])); cur = n + "r"
        i += 1
    else: i += 1                                                  # InputLayer
graph = helper.make_graph(nodes, "blur", [helper.make_tensor_value_info("input", TensorProto.FLOAT, ["N", 1, 48, 48])],
                          [helper.make_tensor_value_info(cur, TensorProto.FLOAT, ["N", 1])], inits)
out = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)]); out.ir_version = 8
# le dernier nœud s'appelle « output »
for n in out.graph.node:
    if cur in n.output: n.output[0] = "output"
out.graph.output[0].name = "output"
onnx.checker.check_model(out); onnx.save(out, sys.argv[2])
print(f"{sys.argv[2]} : {os.path.getsize(sys.argv[2])/1024:.0f} Ko, {len(nodes)} nœuds")
