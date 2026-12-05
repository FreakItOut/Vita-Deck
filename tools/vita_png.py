#!/usr/bin/env python3
"""Erzeugt Vita-kompatible LiveArea-PNGs.

Die Vita akzeptiert fuer sce_sys-Grafiken nur PNGs mit:
  bit_depth = 8, color_type = 3 (8-Bit-Palette), keine Alpha-Daten.

Dieses Skript quantisiert die von make-assets.ps1 erzeugten Bilder auf
256 Farben und schreibt die PNG-Chunks selbst, damit die IHDR-Werte
garantiert stimmen. Zusaetzlich entsteht pic0.png (960x544).
"""

from __future__ import annotations

import os
import struct
import sys
import zlib

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    print("FEHLER: Pillow fehlt. Bitte installieren: python -m pip install pillow", file=sys.stderr)
    sys.exit(1)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCE = os.path.join(ROOT, "vita", "sce_sys")
LIVEAREA = os.path.join(SCE, "livearea", "contents")


def chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def write_indexed_png(path: str, image: Image.Image) -> None:
    rgb = image.convert("RGB")
    indexed = rgb.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    palette = indexed.getpalette() or []
    palette += [0] * (768 - len(palette))
    palette_bytes = bytes(palette[:768])
    width, height = indexed.size
    pixels = indexed.tobytes()
    raw = b"".join(b"\x00" + pixels[y * width:(y + 1) * width] for y in range(height))

    data = bytearray(b"\x89PNG\r\n\x1a\n")
    data += chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 3, 0, 0, 0))
    data += chunk(b"PLTE", palette_bytes)
    data += chunk(b"IDAT", zlib.compress(raw, 9))
    data += chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as handle:
        handle.write(data)
    print(f"  {os.path.relpath(path, ROOT)}: {width}x{height}, depth=8, palette")


def flatten(path: str, background=(8, 8, 10)) -> Image.Image:
    image = Image.open(path).convert("RGBA")
    canvas = Image.new("RGB", image.size, background)
    canvas.paste(image, (0, 0), image.split()[3])
    return canvas


def main() -> int:
    icon0 = os.path.join(SCE, "icon0.png")
    bg = os.path.join(LIVEAREA, "bg.png")
    startup = os.path.join(LIVEAREA, "startup.png")
    pic0 = os.path.join(SCE, "pic0.png")

    for path in (icon0, bg, startup, pic0):
        if not os.path.exists(path):
            print(f"FEHLER: {path} fehlt. Zuerst tools/make_brand_assets.py ausfuehren.", file=sys.stderr)
            return 1

    write_indexed_png(icon0, flatten(icon0))
    write_indexed_png(bg, flatten(bg))
    write_indexed_png(startup, flatten(startup))
    write_indexed_png(pic0, flatten(pic0))

    for path in (icon0, bg, startup, pic0):
        with open(path, "rb") as handle:
            header = handle.read(26)
        if header[:8] != b"\x89PNG\r\n\x1a\n" or header[24] != 8 or header[25] != 3:
            print(f"FEHLER: {path} ist kein 8-Bit-Paletten-PNG.", file=sys.stderr)
            return 1
    print("Alle Vita-PNGs sind 8-Bit-Palette (color type 3).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
