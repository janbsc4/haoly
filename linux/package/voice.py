"""Makes linux/build/voice/ out of a Mandarin voice that takes pinyin, for app/voice.cpp.

    voice.py <folder with model-steps-3.onnx, vocos-16khz-univ.onnx and tokens.txt> <output folder>

The voice comes as two models: one draws a spectrogram of the syllables, the other turns that into
sound. This joins them, so that the app only gives pinyin and gets samples at 16 kHz.
"""
import pathlib
import shutil
import sys

import numpy as np
import onnx
from onnx import TensorProto, compose, helper, numpy_helper

source, output = map(pathlib.Path, sys.argv[1:])
FFT, HOP = 1024, 256

speaker = compose.add_prefix(onnx.load(source / "model-steps-3.onnx"), "speaker/")
vocoder = compose.add_prefix(onnx.load(source / "vocos-16khz-univ.onnx"), "vocoder/")
del vocoder.metadata_props[:]
model = compose.merge_models(speaker, vocoder, io_map=[("speaker/mel", "vocoder/mels")])
graph = model.graph


def constant(name, values, kind):
    graph.initializer.append(numpy_helper.from_array(np.array(values, kind), name))


# What the app does not have to choose. The length setting makes the voice stutter when it is not 1.
constant("speaker/noise_scale", [0.667], np.float32)
constant("speaker/length_scale", [1], np.float32)
constant("second", [1], np.int64)
constant("unit", [1], np.float32)
start = [
    helper.make_node("Identity", ["syllables"], ["speaker/x"]),
    helper.make_node("Shape", ["syllables"], ["shape"]),
    helper.make_node("Gather", ["shape", "second"], ["speaker/x_length"], axis=0),
]

# So it speaks slowly by stretching the spectrogram, which keeps the pitch, and with it the tones.
for node in graph.node:
    for index, name in enumerate(node.input):
        if name == "speaker/mel":
            node.input[index] = "stretched"
drawn = next(index for index, node in enumerate(graph.node) if "speaker/mel" in node.output) + 1
stretch = [
    helper.make_node("Concat", ["unit", "unit", "slowness"], ["scales"], axis=0),
    helper.make_node("Resize", ["speaker/mel", "", "scales"], ["stretched"], mode="linear"),
]

# The inverse Fourier transform with which the second model is meant to end, as a convolution.
angles = 2 * np.pi * np.arange(FFT // 2 + 1)[:, None] * np.arange(FFT) / FFT
window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(FFT) / FFT)
weights = np.full((FFT // 2 + 1, 1), 2.0)
weights[0] = weights[-1] = 1
# Windows a quarter of their length apart add up to 1.5 once squared.
weights = weights * window / FFT / 1.5
constant("waves", np.concatenate([np.cos(angles) * weights, -np.sin(angles) * weights])[:, None, :], np.float32)
end = [
    helper.make_node("Mul", ["vocoder/mag", "vocoder/x"], ["real"]),
    helper.make_node("Mul", ["vocoder/mag", "vocoder/y"], ["imaginary"]),
    helper.make_node("Concat", ["real", "imaginary"], ["spectrum"], axis=1),
    helper.make_node("ConvTranspose", ["spectrum", "waves"], ["samples"], strides=[HOP], pads=[FFT // 2, FFT // 2]),
]

# Half the size: 16-bit weights in the file, which become 32-bit ones when it is opened.
widen = []
for tensor in graph.initializer:
    if tensor.data_type == TensorProto.FLOAT and np.prod(tensor.dims) >= 1024:
        name = tensor.name
        tensor.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(tensor).astype(np.float16), name + "/half"))
        widen.append(helper.make_node("Cast", [name + "/half"], [name], to=TensorProto.FLOAT))

nodes = [*widen, *start, *graph.node[:drawn], *stretch, *graph.node[drawn:], *end]
del graph.node[:], graph.input[:], graph.output[:]
graph.node.extend(nodes)
graph.input.extend([
    helper.make_tensor_value_info("syllables", TensorProto.INT64, [1, None]),
    helper.make_tensor_value_info("slowness", TensorProto.FLOAT, [1]),
])
graph.output.append(helper.make_tensor_value_info("samples", TensorProto.FLOAT, [1, 1, None]))
onnx.checker.check_model(model)
output.mkdir(parents=True, exist_ok=True)
shutil.copy(source / "tokens.txt", output)
onnx.save(model, output / "voice.onnx")
