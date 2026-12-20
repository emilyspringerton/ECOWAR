#!/usr/bin/env python3
"""Web copies of the ECOWAR sprites: each assets/ecowar_art/sprites/*.png -> web/sprites/*.webp, longest side
at most 220 px (the game draws a unit ~90 px and a tower ~150 px tall; 220 keeps tablets sharp). Also writes
web/sprites/atlas.json with each sprite's web size."""
import json, os, sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
os.makedirs(dst, exist_ok=True)
atlas = json.load(open(os.path.join(src, "atlas.json")))["sprites"]
out = {}
for s in atlas:
    im = Image.open(os.path.join(src, s["name"] + ".png")).convert("RGBA")
    k = min(1.0, 220.0 / max(im.size))
    if k < 1.0: im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    im.save(os.path.join(dst, s["name"] + ".webp"), "WEBP", quality=88, method=6)
    out[s["name"]] = [im.width, im.height]
json.dump(out, open(os.path.join(dst, "atlas.json"), "w"), separators=(",", ":"))
print(len(out), "web sprites")
