#!/usr/bin/env python3
"""Writes the hero's film grain: a small tile that repeats without seams.

Each pixel is black or white at a low, random opacity, so laid over a gradient
it adds texture and hides colour banding. Standard library only.
Run from this folder: python3 grain.py
"""
import random
import struct
import zlib

TILE = 96  # points; the tile repeats, so its size only sets the file size
ALPHAS = [0, 6, 12, 20, 28, 38, 50, 64]  # out of 255, for white then black


def chunk(kind: bytes, data: bytes) -> bytes:
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))


def write(path: str, size: int, seed: int) -> None:
    rng = random.Random(seed)
    rows = bytearray()
    for _ in range(size):
        rows.append(0)  # no filter
        for _ in range(size // 2):
            byte = 0
            for _ in range(2):
                g = rng.gauss(0, 1)
                level = min(7, int(abs(g) * 3))
                byte = (byte << 4) | (level if g > 0 else 8 + level)
            rows.append(byte)
    palette = bytes([255, 255, 255] * 8 + [0, 0, 0] * 8)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 4, 3, 0, 0, 0))
    png += chunk(b"PLTE", palette)
    png += chunk(b"tRNS", bytes(ALPHAS * 2))
    png += chunk(b"IDAT", zlib.compress(bytes(rows), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


for scale, suffix in ((1, ""), (2, "@2x"), (3, "@3x")):
    write(f"../images/grain{suffix}.png", TILE * scale, seed=13 + scale)
