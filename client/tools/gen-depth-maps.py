#!/usr/bin/env python
"""Generate character depth maps with Depth Anything V2 (ONNX).

The output is an 8-bit grayscale PNG at the same size as the source art:
- bright = closer to the viewer (height 1)
- the transparent background is forced to 0, so the shader gets a clean cliff
  at the silhouette.

Usage:
  python gen-depth-maps.py --model MODEL.onnx --input ART.png --out OUT.png
  python gen-depth-maps.py --model MODEL.onnx --input-dir ART_DIR --out-dir OUT_DIR
  python gen-depth-maps.py --model MODEL.onnx --input ART.png --preview PREVIEW.png

This script is intentionally dependency-light (onnxruntime + pillow + numpy);
it does not use torch or transformers.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter

MODEL_SIZE = 518
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def open_rgba(path: Path) -> Image.Image:
    img = Image.open(path)
    if img.mode != "RGBA":
        img = img.convert("RGBA")
    return img


def make_input(img: Image.Image) -> np.ndarray:
    """Composite onto white so the transparent background is a clean far plane."""
    white = Image.new("RGBA", img.size, (255, 255, 255, 255))
    rgb = Image.alpha_composite(white, img).convert("RGB")
    small = rgb.resize((MODEL_SIZE, MODEL_SIZE), Image.BICUBIC)
    x = np.asarray(small, dtype=np.float32) / 255.0
    x = (x - MEAN) / STD
    return np.ascontiguousarray(x.transpose(2, 0, 1)[None])


def predict(session: ort.InferenceSession, img: Image.Image) -> np.ndarray:
    """Return a float32 height map in [0, 1] at the image's original size."""
    out = session.run(None, {"pixel_values": make_input(img)})[0]
    depth = np.squeeze(out).astype(np.float32)

    # Normalize robustly; per-image normalization keeps every card readable.
    lo, hi = np.percentile(depth, 2), np.percentile(depth, 98)
    depth = np.clip((depth - lo) / max(float(hi - lo), 1e-6), 0.0, 1.0)

    height = Image.fromarray((depth * 255.0).astype(np.uint8), mode="L")
    height = height.resize(img.size, Image.BICUBIC)
    # Remove model speckle but keep facial / clothing volume.
    height = height.filter(ImageFilter.GaussianBlur(2))

    h = np.asarray(height, dtype=np.float32) / 255.0

    # Depth Anything output may be "relative inverse depth" (near = bright).
    # The character usually has a higher value than the white background; if
    # a model revision flips that, pass --invert.
    alpha = np.asarray(img.split()[-1], dtype=np.float32) / 255.0
    h *= alpha

    # Normalize inside the silhouette so the front of the character is 1.
    mask = alpha > 0.02
    if mask.any():
        lo, hi = np.percentile(h[mask], 2), np.percentile(h[mask], 98)
        h = np.clip((h - lo) / max(float(hi - lo), 1e-6), 0.0, 1.0)
        h *= alpha
    return h


def save_depth(h: np.ndarray, out: Path, long_side: int) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    img = Image.fromarray((h * 255.0).round().astype(np.uint8), mode="L")
    if long_side > 0 and max(img.size) > long_side:
        scale = long_side / max(img.size)
        target = (max(1, round(img.width * scale)), max(1, round(img.height * scale)))
        # Depth is low-frequency; bilinear downsizing is enough and keeps files small.
        img = img.resize(target, Image.BILINEAR)
    img.save(out)


def save_preview(img: Image.Image, h: np.ndarray, out: Path) -> None:
    """Side-by-side art (checkerboard) + depth, useful for eyeballing."""
    out.parent.mkdir(parents=True, exist_ok=True)
    w, hgt = img.size
    checker = Image.new("RGB", (w, hgt), (230, 230, 230))
    px = checker.load()
    step = 16
    for y in range(hgt):
        for x in range(w):
            if ((x // step) + (y // step)) % 2:
                px[x, y] = (200, 200, 200)
    art = Image.alpha_composite(checker.convert("RGBA"), img).convert("RGB")
    depth = Image.fromarray((h * 255.0).round().astype(np.uint8), mode="L").convert("RGB")
    preview = Image.new("RGB", (w * 2, hgt))
    preview.paste(art, (0, 0))
    preview.paste(depth, (w, 0))
    preview.save(out)


def collect_inputs(args: argparse.Namespace) -> list[Path]:
    if args.input:
        return [Path(args.input)]
    root = Path(args.input_dir)
    return sorted(p for p in root.glob("*.png") if p.is_file())


def output_path_for(src: Path, args: argparse.Namespace) -> Path:
    if args.out:
        return Path(args.out)
    return Path(args.out_dir) / (src.stem + ".png")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True, help="Depth Anything V2 ONNX model")
    parser.add_argument("--input", help="single source PNG")
    parser.add_argument("--input-dir", help="folder of source PNGs")
    parser.add_argument("--out", help="output PNG for --input")
    parser.add_argument("--out-dir", help="output folder for --input-dir")
    parser.add_argument("--preview", help="optional side-by-side preview PNG (single input)")
    parser.add_argument("--invert", action="store_true", help="invert depth if the model is reversed")
    parser.add_argument("--limit", type=int, default=0, help="only process first N inputs")
    parser.add_argument(
        "--long-side",
        type=int,
        default=320,
        help="save depth at this long side (0 = keep source size); 320 is plenty for lighting",
    )
    parser.add_argument("--threads", type=int, default=0, help="onnxruntime intra-op threads (0 = auto)")
    args = parser.parse_args()

    if not args.input and not args.input_dir:
        parser.error("pass --input or --input-dir")
    if args.input and not args.out:
        parser.error("--input requires --out")
    if args.input_dir and not args.out_dir:
        parser.error("--input-dir requires --out-dir")

    so = ort.SessionOptions()
    so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    if args.threads > 0:
        so.intra_op_num_threads = args.threads
    session = ort.InferenceSession(
        args.model,
        sess_options=so,
        providers=["CPUExecutionProvider"],
    )

    inputs = collect_inputs(args)
    if args.limit > 0:
        inputs = inputs[: args.limit]

    print(f"model: {args.model}")
    print(f"inputs: {len(inputs)}")
    for i, src in enumerate(inputs, 1):
        img = open_rgba(src)
        h = predict(session, img)
        if args.invert:
            h = 1.0 - h
            h *= np.asarray(img.split()[-1], dtype=np.float32) / 255.0
        dst = output_path_for(src, args)
        save_depth(h, dst, args.long_side)
        if args.preview and args.input:
            save_preview(img, h, Path(args.preview))
        print(f"[{i}/{len(inputs)}] {src.name} -> {dst}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
