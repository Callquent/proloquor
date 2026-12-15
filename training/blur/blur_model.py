import keras
from keras import layers

def conv_bn(x, n, stride=1):
    x = layers.Conv2D(n, 3, strides=stride, padding="same", use_bias=False)(x)
    x = layers.BatchNormalization()(x)
    return layers.ReLU()(x)

def build():
    """Carré 48×48 en niveaux de gris, normalisé (moyenne 0, écart-type 1) -> log(1 + force du flou en pixels)."""
    i = keras.Input((48, 48, 1))
    x = conv_bn(i, 8)
    x = conv_bn(x, 16, 2); x = conv_bn(x, 16)
    x = conv_bn(x, 32, 2); x = conv_bn(x, 32)
    x = conv_bn(x, 48, 2)
    x = layers.Concatenate()([layers.GlobalAveragePooling2D()(x), layers.GlobalMaxPooling2D()(x)])
    x = layers.Dense(32, activation="relu")(x)
    return keras.Model(i, layers.Dense(1)(x))
