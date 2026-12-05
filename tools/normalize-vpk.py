#!/usr/bin/env python3
"""Normalisiert VPK-ZIP-Metadaten fuer reproduzierbare Builds."""

import os
import sys
import zipfile

FIXED_DATE = (1980, 1, 1, 0, 0, 0)


def normalize(path: str) -> None:
    temp = path + ".repro"
    with zipfile.ZipFile(path, "r") as source:
        entries = sorted(source.infolist(), key=lambda item: item.filename)
        with zipfile.ZipFile(temp, "w") as target:
            for entry in entries:
                data = source.read(entry.filename)
                info = zipfile.ZipInfo(entry.filename, date_time=FIXED_DATE)
                info.compress_type = entry.compress_type
                info.external_attr = entry.external_attr
                info.internal_attr = entry.internal_attr
                info.create_system = entry.create_system
                info.flag_bits = entry.flag_bits & ~0x08
                target.writestr(info, data)
    os.replace(temp, path)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Aufruf: python tools/normalize-vpk.py dist/VitaDeck.vpk")
        sys.exit(2)
    normalize(sys.argv[1])
    print(f"VPK normalisiert: {sys.argv[1]}")
