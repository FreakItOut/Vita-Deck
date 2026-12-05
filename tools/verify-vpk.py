#!/usr/bin/env python3
"""Prueft eine Vita-Deck-VPK auf die haeufigsten Installationsfehler.

Prueft:
  - eboot.bin ist ein SELF
  - param.sfo mit TITLE_ID/APP_VER/CATEGORY
  - alle sce_sys-PNGs: 8 Bit, color type 3 (Palette), keine tRNS
  - Groessen der LiveArea-Grafiken
  - pic0.png vorhanden
"""

from __future__ import annotations

import os
import struct
import sys
import zipfile

EXPECTED = {
    "sce_sys/icon0.png": (128, 128),
    "sce_sys/pic0.png": (960, 544),
    "sce_sys/livearea/contents/bg.png": (840, 500),
    "sce_sys/livearea/contents/startup.png": (280, 158),
}


def read_sfo(data: bytes) -> dict[str, str]:
    if data[:4] != b"\x00PSF":
        raise ValueError("param.sfo hat keinen PSF-Header")
    key_offset, data_offset, count = struct.unpack_from("<III", data, 8)
    values: dict[str, str] = {}
    for index in range(count):
        key_rel, fmt, length, _maxlen, value_rel = struct.unpack_from("<HHIII", data, 20 + index * 16)
        key_start = key_offset + key_rel
        key_end = data.index(b"\x00", key_start)
        key = data[key_start:key_end].decode("utf-8", "replace")
        raw = data[data_offset + value_rel:data_offset + value_rel + length]
        if fmt == 0x0204:
            values[key] = raw.split(b"\x00")[0].decode("utf-8", "replace")
        elif fmt == 0x0404:
            values[key] = str(struct.unpack("<I", raw.ljust(4, b"\x00")[:4])[0])
        else:
            values[key] = raw.hex()
    return values


def chunks(data: bytes) -> list[str]:
    result = []
    pos = 8
    while pos + 12 <= len(data):
        length = int.from_bytes(data[pos:pos + 4], "big")
        tag = data[pos + 4:pos + 8].decode("latin1")
        result.append(tag)
        pos += 12 + length
        if tag == "IEND":
            break
    return result


def main(path: str) -> int:
    failures = 0
    if not os.path.exists(path):
        print(f"FEHLER: {path} fehlt")
        return 1
    with zipfile.ZipFile(path) as archive:
        names = set(archive.namelist())
        if "eboot.bin" not in names or "sce_sys/param.sfo" not in names:
            print("FEHLER: eboot.bin oder sce_sys/param.sfo fehlt")
            failures += 1
        else:
            eboot = archive.read("eboot.bin")
            if eboot[:4] != b"SCE\x00":
                print("FEHLER: eboot.bin ist kein SELF")
                failures += 1
            else:
                print(f"OK eboot.bin: SELF, {len(eboot)} Bytes")
            sfo = read_sfo(archive.read("sce_sys/param.sfo"))
            print(f"OK param.sfo: TITLE_ID={sfo.get('TITLE_ID')} APP_VER={sfo.get('APP_VER')} CATEGORY={sfo.get('CATEGORY')}")
            if not sfo.get("TITLE_ID"):
                print("FEHLER: TITLE_ID fehlt")
                failures += 1

        for name, (width, height) in EXPECTED.items():
            if name not in names:
                print(f"FEHLER: {name} fehlt")
                failures += 1
                continue
            data = archive.read(name)
            if data[:8] != b"\x89PNG\r\n\x1a\n":
                print(f"FEHLER: {name} ist kein PNG")
                failures += 1
                continue
            w = int.from_bytes(data[16:20], "big")
            h = int.from_bytes(data[20:24], "big")
            depth = data[24]
            color_type = data[25]
            tags = chunks(data)
            problems = []
            if (w, h) != (width, height):
                problems.append(f"Groesse {w}x{h} statt {width}x{height}")
            if depth != 8:
                problems.append(f"bit depth {depth} statt 8")
            if color_type != 3:
                problems.append(f"color type {color_type} statt 3")
            if "tRNS" in tags:
                problems.append("tRNS/Alpha vorhanden")
            if problems:
                print(f"FEHLER {name}: " + ", ".join(problems))
                failures += 1
            else:
                print(f"OK {name}: {w}x{h}, 8-Bit-Palette, ohne Alpha")

        template = "sce_sys/livearea/contents/template.xml"
        if template not in names:
            print(f"FEHLER: {template} fehlt")
            failures += 1
        else:
            print("OK template.xml vorhanden")

    if failures:
        print(f"\n{failures} Problem(e) gefunden.")
        return 1
    print("\nVPK ist fuer die Installation vorbereitet.")
    return 0


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else os.path.join("dist", "VitaDeck.vpk")
    raise SystemExit(main(target))
