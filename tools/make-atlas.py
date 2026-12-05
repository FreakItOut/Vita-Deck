"""Erzeugt den PNG-Icon-Atlas und die Namensliste für die Vita-App.

Eigene Icons liegen als PNG in assets/vita/icons/. Der Dateiname (ohne .png)
wird zum Icon-Namen im Deck-Editor, z. B. exotic.png -> icon "exotic".
"""

from __future__ import annotations

import math
import re
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "vita" / "atlas.png"
ICON_DIR = ROOT / "assets" / "vita" / "icons"
HEADER = ROOT / "vita" / "src" / "atlas_icons.h"
CELL = 64
COLS = 8
SS = 4

BUILTINS = [
    "bolt", "postmaster", "vault", "star", "calendar", "xur",
    "flag", "loadout", "grid", "overlay", "refresh", "pulse",
    "build", "back", "collection", "vendor", "week", "settings", "check",
    "weapon", "armor", "engram", "material",
]


def scaled(points):
    return [(x * CELL / 24.0 * SS, y * CELL / 24.0 * SS) for x, y in points]


def draw_icon(draw: ImageDraw.ImageDraw, index: int, offset):
    ox, oy = offset

    def p(points):
        return [(ox + x, oy + y) for x, y in scaled(points)]

    def line(points, width=2.4):
        draw.line(p(points), fill=255, width=max(1, round(width * CELL / 24.0 * SS)), joint="curve")

    def rect(x, y, w, h, width=2.4):
        draw.rounded_rectangle(
            [ox + x * CELL / 24.0 * SS, oy + y * CELL / 24.0 * SS,
             ox + (x + w) * CELL / 24.0 * SS, oy + (y + h) * CELL / 24.0 * SS],
            radius=2.0 * CELL / 24.0 * SS,
            outline=255,
            width=max(1, round(width * CELL / 24.0 * SS)),
        )

    def fill_rect(x, y, w, h):
        draw.rounded_rectangle(
            [ox + x * CELL / 24.0 * SS, oy + y * CELL / 24.0 * SS,
             ox + (x + w) * CELL / 24.0 * SS, oy + (y + h) * CELL / 24.0 * SS],
            radius=1.0 * CELL / 24.0 * SS,
            fill=255,
        )

    def circle(cx, cy, radius, width=0):
        box = [
            ox + (cx - radius) * CELL / 24.0 * SS,
            oy + (cy - radius) * CELL / 24.0 * SS,
            ox + (cx + radius) * CELL / 24.0 * SS,
            oy + (cy + radius) * CELL / 24.0 * SS,
        ]
        if width:
            draw.ellipse(box, outline=255, width=max(1, round(width * CELL / 24.0 * SS)))
        else:
            draw.ellipse(box, fill=255)

    def polygon(points):
        draw.polygon(p(points), fill=255)

    if index == 0:  # bolt
        polygon([(13, 2), (5, 13), (11, 13), (9, 22), (19, 10), (13, 10)])
    elif index == 1:  # postmaster
        rect(3, 5, 18, 9, 2.0)
        line([(4, 9), (12, 15), (20, 9)], 2.0)
    elif index == 2:  # vault
        rect(3, 4, 18, 13, 2.0)
        line([(9, 8), (9, 17)], 1.8)
        line([(15, 8), (15, 17)], 1.8)
        line([(9, 12.5), (15, 12.5)], 1.8)
    elif index == 3:  # star
        points = []
        for i in range(10):
            angle = -math.pi / 2 + i * math.pi / 5
            radius = 9.5 if i % 2 == 0 else 4.0
            points.append((12 + math.cos(angle) * radius, 12 + math.sin(angle) * radius))
        polygon(points)
    elif index == 4:  # calendar
        rect(3, 5, 18, 11, 2.0)
        fill_rect(3, 5, 18, 4)
        line([(7, 2), (7, 7)], 2.2)
        line([(17, 2), (17, 7)], 2.2)
        for row in range(2):
            for col in range(3):
                circle(7.5 + col * 4.5, 12.5 + row * 4.0, 1.1)
    elif index == 5:  # xur
        circle(12, 12, 9.0, 2.2)
        draw.arc(
            [ox + 8.0 * CELL / 24.0 * SS, oy + 5.5 * CELL / 24.0 * SS,
             ox + 16.0 * CELL / 24.0 * SS, oy + 14.0 * CELL / 24.0 * SS],
            start=200, end=20, fill=255, width=round(2.2 * CELL / 24.0 * SS),
        )
        circle(12, 17.5, 1.2)
    elif index == 6:  # flag
        line([(6, 3), (6, 21)], 2.4)
        polygon([(8, 4), (20, 4), (17, 8.5), (20, 13), (8, 13)])
    elif index == 7:  # loadout
        for y in (6.5, 12, 17.5):
            line([(3, y), (21, y)], 1.8)
        circle(7, 6.5, 2.4)
        circle(15, 12, 2.4)
        circle(10, 17.5, 2.4)
    elif index == 8:  # grid
        for x, y in ((3, 3), (13, 3), (3, 13), (13, 13)):
            fill_rect(x, y, 8, 8)
    elif index == 9:  # overlay
        rect(3, 3, 13, 13, 2.0)
        rect(8, 8, 13, 13, 2.0)
    elif index == 10:  # refresh
        draw.arc(
            [ox + 3.5 * CELL / 24.0 * SS, oy + 3.5 * CELL / 24.0 * SS,
             ox + 20.5 * CELL / 24.0 * SS, oy + 20.5 * CELL / 24.0 * SS],
            start=-25, end=245, fill=255, width=round(2.4 * CELL / 24.0 * SS),
        )
        polygon([(19, 4), (21, 11), (14, 8)])
    elif index == 11:  # pulse
        line([(2, 12), (6, 12), (8.5, 5), (12, 19), (15, 9), (17.5, 12), (22, 12)], 2.2)
    elif index == 12:  # build
        line([(4, 20), (14, 10)], 2.4)
        circle(16.5, 7.5, 4.5, 2.2)
        line([(19, 5), (21, 3)], 2.4)
    elif index == 13:  # back
        line([(15, 5), (8, 12), (15, 19)], 2.6)
    elif index == 14:  # collection
        for y in (4, 10, 16):
            fill_rect(4, y, 16, 4.2)
    elif index == 15:  # vendor
        fill_rect(3, 4, 18, 5)
        rect(4, 9, 16, 11, 2.0)
        line([(4, 13), (20, 13)], 1.7)
        fill_rect(10, 15, 4, 5)
    elif index == 16:  # week
        rect(3, 4, 18, 17, 2.2)
        line([(3, 9), (21, 9)], 1.7)
        for row in range(3):
            for col in range(3):
                circle(8 + col * 4, 12.5 + row * 3, 1.0)
    elif index == 17:  # settings
        circle(12, 12, 7, 2.2)
        for i in range(8):
            angle = i * math.pi / 4
            line([(12 + math.cos(angle) * 8.2, 12 + math.sin(angle) * 8.2),
                  (12 + math.cos(angle) * 10.5, 12 + math.sin(angle) * 10.5)], 2.2)
    elif index == 18:  # check
        line([(4, 12), (9.5, 18), (20, 5)], 3.4)
    elif index == 19:  # weapon
        line([(3, 19), (13, 9)], 3.0)
        line([(12, 6), (18, 6)], 2.4)
        polygon([(15, 3), (22, 9), (19, 11), (13, 5)])
        line([(9, 15), (11, 17)], 2.0)
    elif index == 20:  # armor
        polygon([(7, 3), (10, 5), (14, 5), (17, 3), (21, 7), (18, 10), (18, 21), (6, 21), (6, 10), (3, 7)])
        polygon([(10, 9), (14, 9), (13, 17), (11, 17)])
    elif index == 21:  # engram
        polygon([(12, 2), (21, 10), (12, 22), (3, 10)])
        line([(3, 10), (21, 10)], 2.0)
    elif index == 22:  # material
        polygon([(12, 2), (19, 8), (17, 20), (7, 20), (5, 8)])
        line([(8, 10), (15, 10)], 1.8)
        line([(12, 2), (9, 20)], 1.4)
        line([(12, 2), (16, 20)], 1.4)


def custom_icons():
    if not ICON_DIR.exists():
        return []
    result = []
    for file in sorted(ICON_DIR.glob("*.png")):
        name = re.sub(r"[^a-zA-Z0-9._-]", "", file.stem)[:32]
        if name and name not in BUILTINS:
            result.append((name, file))
    return result


def write_header(names):
    lines = [
        "#ifndef VD_ATLAS_ICONS_H",
        "#define VD_ATLAS_ICONS_H",
        "",
        f"#define VD_ATLAS_BUILTIN {len(BUILTINS)}",
        f"#define VD_ATLAS_COUNT {len(names)}",
        f"#define VD_ATLAS_COLUMNS {COLS}",
        "",
        "static const char *VD_ATLAS_NAMES[VD_ATLAS_COUNT] = {",
    ]
    for name in names:
        lines.append(f'    "{name}",')
    lines.append("};")
    lines.append("")
    lines.append("#endif")
    lines.append("")
    HEADER.write_text("\n".join(lines), encoding="ascii")


def main():
    extras = custom_icons()
    names = BUILTINS + [name for name, _ in extras]
    count = len(names)
    rows = 4
    while rows * COLS < count:
        rows *= 2
    image = Image.new("L", (COLS * CELL * SS, rows * CELL * SS), 0)
    draw = ImageDraw.Draw(image)
    for index in range(len(BUILTINS)):
        draw_icon(draw, index, ((index % COLS) * CELL * SS, (index // COLS) * CELL * SS))
    image = image.resize((COLS * CELL, rows * CELL), Image.LANCZOS)
    rgba = Image.new("RGBA", image.size, (255, 255, 255, 0))
    rgba.paste((255, 255, 255), (0, 0), image)
    for offset, (_, file) in enumerate(extras):
        slot = len(BUILTINS) + offset
        icon = Image.open(file).convert("RGBA")
        icon.thumbnail((CELL - 8, CELL - 8), Image.LANCZOS)
        x = (slot % COLS) * CELL + (CELL - icon.width) // 2
        y = (slot // COLS) * CELL + (CELL - icon.height) // 2
        rgba.alpha_composite(icon, (x, y))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    rgba.save(OUT)
    write_header(names)
    print(f"Atlas: {OUT} ({rgba.width}x{rgba.height}), {count} Icons, {len(extras)} eigene")
    print(f"Header: {HEADER}")


if __name__ == "__main__":
    main()
