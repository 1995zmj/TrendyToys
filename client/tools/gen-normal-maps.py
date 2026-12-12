#!/usr/bin/env python
"""Generate detail normal maps for character lighting.

This does NOT re-encode the AI depth into a normal map (that would carry the
same information the shader already derives). Instead it extracts high-frequency
surface detail from the original artwork (cloth folds, hair strands, line-art
edges) and encodes it as a tangent-space detail normal:

    high-pass(luminance) -> gradient -> normal.xy, z = 1

The runtime shader keeps using the depth map for macro volume + parallax and
adds this map's xy as a detail perturbation.

Usage:
  python gen-normal-maps.py --art-dir ../assets/bundle/game/art/toys/winter \
      --depth-dir ../assets/bundle/game/art/depth/winter \
      --out-dir ../assets/bundle/game/art/normal/winter \
      --names 01-carrot,18-candied-haw,39-quiet-night

Output is an RGB PNG at the depth map's size (default 280x320), with flat
normals outside the character silhouette.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


def load_art(path: Path, size: tuple[int, int]) -> np.ndarray:
    img = Image.open(path)
    if img.mode != "RGBA":
        img = img.convert("RGBA")
    if img.size != size:
        img = img.resize(size, Image.BICUBIC)
    return np.asarray(img, dtype=np.float32) / 255.0


def load_depth(path: Path, size: tuple[int, int]) -> np.ndarray:
    img = Image.open(path).convert("L")
    if img.size != size:
        img = img.resize(size, Image.BILINEAR)
    return np.asarray(img, dtype=np.float32) / 255.0


def detail_normal(rgba: np.ndarray, blur_radius: float, strength: float, flip_y: bool) -> np.ndarray:
    """Return an RGB normal map in [0, 1] from artwork luminance high-pass."""
    rgb = rgba[..., :3]
    alpha = rgba[..., 3]
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]

    lum_img = Image.fromarray((np.clip(lum, 0, 1) * 255).round().astype(np.uint8), mode="L")
    blur = lum_img.filter(ImageFilter.GaussianBlur(blur_radius))
    low = np.asarray(blur, dtype=np.float32) / 255.0
    hp = (lum - low) * alpha

    # Central differences; normal = normalize(-dh/dx, -dh/dy, 1).
    gx = np.zeros_like(hp)
    gy = np.zeros_like(hp)
    gx[:, 1:-1] = (hp[:, 2:] - hp[:, :-2]) * 0.5
    gy[1:-1, :] = (hp[2:, :] - hp[:-2, :]) * 0.5
    if flip_y:
        gy = -gy

    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(nx)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx /= length
    ny /= length
    nz /= length

    # Mask: flat normal outside the silhouette.
    inside = alpha > 0.02
    nx = np.where(inside, nx, 0.0)
    ny = np.where(inside, ny, 0.0)
    nz = np.where(inside, nz, 1.0)

    out = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
    return np.clip(out * 255.0, 0, 255).round().astype(np.uint8)


def save_preview(art: np.ndarray, normal: np.ndarray, out: Path) -> None:
    a = Image.fromarray((np.clip(art, 0, 1) * 255).astype(np.uint8), mode="RGBA")
    checker = Image.new("RGBA", a.size, (230, 230, 230, 255))
    art_img = Image.alpha_composite(checker, a).convert("RGB")
    n = Image.fromarray(normal, mode="RGB")
    w, h = art_img.size
    canvas = Image.new("RGB", (w * 2, h))
    canvas.paste(art_img, (0, 0))
    canvas.paste(n, (w, 0))
    canvas.save(out)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--art-dir", required=True)
    parser.add_argument("--depth-dir", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--names", required=True, help="comma separated basenames, e.g. 01-carrot,02-berry")
    parser.add_argument("--blur", type=float, default=4.0, help="high-pass blur radius in output pixels")
    parser.add_argument("--detail", type=float, default=12.0, help="detail normal strength")
    parser.add_argument("--flip-y", action="store_true", help="flip green channel if lighting looks inverted")
    parser.add_argument("--preview-dir", help="optional folder for side-by-side previews")
    args = parser.parse_args()

    art_dir = Path(args.art_dir)
    depth_dir = Path(args.depth_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    preview_dir = Path(args.preview_dir) if args.preview_dir else None
    if preview_dir:
        preview_dir.mkdir(parents=True, exist_ok=True)

    names = [n.strip() for n in args.names.split(",") if n.strip()]
    for i, name in enumerate(names, 1):
        art_path = art_dir / f"{name}.png"
        depth_path = depth_dir / f"{name}.png"
        if not art_path.exists() or not depth_path.exists():
            print(f"skip {name}: missing {art_path if not art_path.exists() else depth_path}")
            continue
        depth_img = Image.open(depth_path).convert("L")
        size = depth_img.size
        rgba = load_art(art_path, size)
        normal = detail_normal(rgba, args.blur, args.detail, args.flip_y)
        dst = out_dir / f"{name}.png"
        Image.fromarray(normal, mode="RGB").save(dst)
        print(f"[{i}/{len(names)}] {name} -> {dst}")
        if preview_dir:
            save_preview(rgba, normal, preview_dir / f"{name}-normal-preview.png")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
