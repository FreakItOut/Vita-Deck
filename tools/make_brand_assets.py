#!/usr/bin/env python3
"""Erzeugt alle Marken-Assets aus assets/logo-source.jpg.

Ausgabe:
  assets/icon.png, build/icon.ico
  vita/sce_sys/icon0.png, pic0.png, livearea/contents/bg.png, startup.png
  assets/vita/logo.png (In-App-Logo der Vita)
  renderer/logo.png
  streamdeck-plugin/.../icon.png + icon@2x.png
  build/installerSidebar.bmp, build/installerHeader.bmp
"""

from __future__ import annotations

import json
import os
import sys

try:
    from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont
except ImportError:
    print("FEHLER: Pillow fehlt. Bitte installieren: python -m pip install pillow", file=sys.stderr)
    sys.exit(1)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets", "logo-source.jpg")
with open(os.path.join(ROOT, "package.json"), "r", encoding="utf-8") as _handle:
    APP_VERSION = json.load(_handle).get("version", "")
ASSETS = os.path.join(ROOT, "assets")
VITA_SCE = os.path.join(ROOT, "vita", "sce_sys")
LIVEAREA = os.path.join(VITA_SCE, "livearea", "contents")
VITA_ASSETS = os.path.join(ASSETS, "vita")
RENDERER = os.path.join(ROOT, "renderer")
BUILD = os.path.join(ROOT, "build")
STREAMDECK = os.path.join(ROOT, "streamdeck-plugin", "com.freakitout.vitadeck.sdPlugin")

RED = (225, 27, 34)
RED_BRIGHT = (255, 64, 70)
RED_DEEP = (92, 4, 8)
SILVER = (201, 206, 216)
TEXT = (242, 243, 245)
MUTED = (154, 154, 162)
BG = (8, 8, 10)
PANEL = (18, 18, 21)

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\bahnschrift.ttf",
    r"C:\Windows\Fonts\seguisb.ttf",
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
]


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for candidate in FONT_CANDIDATES:
        if os.path.exists(candidate):
            try:
                return ImageFont.truetype(candidate, size)
            except OSError:
                continue
    return ImageFont.load_default(size)


def rounded(image: Image.Image, radius: int, border: int = 0, border_color=RED) -> Image.Image:
    image = image.convert("RGB")
    width, height = image.size
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, width - 1, height - 1), radius=radius, fill=255)
    result = image.convert("RGBA")
    result.putalpha(mask)
    if border > 0:
        draw = ImageDraw.Draw(result)
        draw.rounded_rectangle(
            (border, border, width - 1 - border, height - 1 - border),
            radius=max(2, radius - border),
            outline=(*border_color, 235),
            width=border,
        )
    return result


def cover(image: Image.Image, width: int, height: int) -> Image.Image:
    scale = max(width / image.width, height / image.height)
    resized = image.resize((round(image.width * scale), round(image.height * scale)), Image.Resampling.LANCZOS)
    left = (resized.width - width) // 2
    top = (resized.height - height) // 2
    return resized.crop((left, top, left + width, top + height))


def brand_background(width: int, height: int, logo: Image.Image) -> Image.Image:
    background = cover(logo, width, height).filter(ImageFilter.GaussianBlur(12))
    background = ImageEnhance.Brightness(background).enhance(0.42)
    flat = Image.new("RGB", (width, height), BG)
    background = Image.blend(background, flat, 0.45)

    glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(glow)
    draw.ellipse((-width * 0.2, -height * 0.5, width * 0.55, height * 0.85), fill=(*RED, 46))
    glow = glow.filter(ImageFilter.GaussianBlur(70))
    background = Image.alpha_composite(background.convert("RGBA"), glow).convert("RGB")

    shade = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(shade)
    for y in range(height):
        alpha = int(40 + 120 * (y / max(1, height - 1)))
        draw.line((0, y, width, y), fill=(0, 0, 0, alpha))
    return Image.alpha_composite(background.convert("RGBA"), shade).convert("RGB")


def label(draw: ImageDraw.ImageDraw, xy, text: str, size: int, color, anchor="la"):
    draw.text(xy, text, font=load_font(size), fill=color, anchor=anchor)


def save_png(image: Image.Image, path: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    image.save(path, format="PNG", optimize=True)
    print(f"  {os.path.relpath(path, ROOT)}: {image.width}x{image.height}")


def save_bmp(image: Image.Image, path: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    image.convert("RGB").save(path, format="BMP")
    print(f"  {os.path.relpath(path, ROOT)}: {image.width}x{image.height}")


def main() -> int:
    if not os.path.exists(SRC):
        print(f"FEHLER: Logo fehlt: {SRC}", file=sys.stderr)
        return 1
    logo = Image.open(SRC).convert("RGB")
    for folder in (ASSETS, VITA_SCE, LIVEAREA, VITA_ASSETS, RENDERER, BUILD, STREAMDECK):
        os.makedirs(folder, exist_ok=True)

    print("Marken-Assets:")

    # App-Icon (Fenster, Tray, PWA) und Windows-ICO
    app_icon = rounded(logo.resize((512, 512), Image.Resampling.LANCZOS), 96, 4)
    save_png(app_icon, os.path.join(ASSETS, "icon.png"))
    app_icon.save(
        os.path.join(BUILD, "icon.ico"),
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
    )
    print(f"  build/icon.ico: 16-256 px")

    # Renderer-Kopf und In-App-Logo der Vita
    save_png(rounded(logo.resize((192, 192), Image.Resampling.LANCZOS), 38, 2), os.path.join(RENDERER, "logo.png"))
    save_png(rounded(logo.resize((256, 256), Image.Resampling.LANCZOS), 48, 3), os.path.join(VITA_ASSETS, "logo.png"))

    # Vita LiveArea
    save_png(rounded(logo.resize((128, 128), Image.Resampling.LANCZOS), 20, 2), os.path.join(VITA_SCE, "icon0.png"))

    bg = brand_background(840, 500, logo)
    mark = rounded(logo.resize((344, 344), Image.Resampling.LANCZOS), 30)
    bg.paste(mark, (44, 78), mark)
    draw = ImageDraw.Draw(bg)
    draw.rectangle((428, 118, 432, 382), fill=RED)
    label(draw, (458, 104), "PLAYSTATION VITA  |  STREAM DECK", 13, SILVER)
    label(draw, (456, 124), "VITA DECK", 60, TEXT)
    label(draw, (458, 198), "STREAM DECK FUER DESTINY 2", 20, RED_BRIGHT)
    label(draw, (458, 230), "Live-Daten  |  Loadouts  |  Aktionen", 14, MUTED)
    label(draw, (458, 276), "DEIN DECK. AUF DER VITA.", 19, TEXT)
    draw.rectangle((458, 306, 604, 309), fill=RED)
    label(draw, (458, 320), "DESTINY 2 TOOL  |  FREAKITOUT", 12, SILVER)
    save_png(bg, os.path.join(LIVEAREA, "bg.png"))

    startup = brand_background(280, 158, logo)
    mark = rounded(logo.resize((136, 136), Image.Resampling.LANCZOS), 22, 2)
    startup.paste(mark, (72, 11), mark)
    save_png(startup, os.path.join(LIVEAREA, "startup.png"))

    pic0 = brand_background(960, 544, logo)
    mark = rounded(logo.resize((300, 300), Image.Resampling.LANCZOS), 26)
    pic0.paste(mark, (330, 60), mark)
    draw = ImageDraw.Draw(pic0)
    label(draw, (480, 366), "VITA DECK", 66, TEXT, "ma")
    label(draw, (480, 446), "STREAM DECK FUER DESTINY 2", 22, RED_BRIGHT, "ma")
    draw.rectangle((410, 486, 550, 489), fill=RED)
    save_png(pic0, os.path.join(VITA_SCE, "pic0.png"))

    # Stream Deck
    save_png(rounded(logo.resize((72, 72), Image.Resampling.LANCZOS), 12, 1), os.path.join(STREAMDECK, "icon.png"))
    save_png(rounded(logo.resize((144, 144), Image.Resampling.LANCZOS), 24, 2), os.path.join(STREAMDECK, "icon@2x.png"))

    # NSIS-Installer (24-Bit-BMP)
    header = Image.new("RGB", (150, 57), BG)
    header_mark = rounded(logo.resize((45, 45), Image.Resampling.LANCZOS), 8, 1)
    header.paste(header_mark, (6, 6), header_mark)
    hdraw = ImageDraw.Draw(header)
    label(hdraw, (58, 6), "VITA DECK", 17, TEXT)
    label(hdraw, (58, 29), "SETUP  ·  FREAKITOUT", 9, RED_BRIGHT)
    save_bmp(header, os.path.join(BUILD, "installerHeader.bmp"))

    sidebar = Image.new("RGB", (164, 314), BG)
    sdraw = ImageDraw.Draw(sidebar)
    for y in range(314):
        mix = y / 313
        sdraw.line((0, y, 164, y), fill=(int(10 + 12 * mix), int(10 + 4 * mix), int(12 + 4 * mix)))
    sdraw.rectangle((0, 0, 5, 314), fill=RED)
    sidebar_mark = rounded(logo.resize((118, 118), Image.Resampling.LANCZOS), 18, 2)
    sidebar.paste(sidebar_mark, (23, 24), sidebar_mark)
    label(sdraw, (82, 160), "VITA DECK", 20, TEXT, "ma")
    label(sdraw, (82, 186), "STREAM DECK", 10, SILVER, "ma")
    label(sdraw, (82, 202), "FUER DESTINY 2", 10, SILVER, "ma")
    sdraw.rectangle((36, 224, 128, 226), fill=RED)
    label(sdraw, (82, 238), "FREAKITOUT", 11, RED_BRIGHT, "ma")
    label(sdraw, (82, 286), APP_VERSION, 9, MUTED, "ma")
    save_bmp(sidebar, os.path.join(BUILD, "installerSidebar.bmp"))

    return 0


if __name__ == "__main__":
    sys.exit(main())
