#!/usr/bin/env python3
# Cut the ECOWAR art sheets into one PNG per sprite + atlas.json (names in reading order).
import cv2, numpy as np, json, os, sys
from PIL import Image
NAMES = {
 1: [["goose_tank_idle","goose_tank_move","goose_tank_drill","goose_tank_deployed"],
     ["otter_sled_idle","otter_sled_move","otter_sled_turn","otter_sled_fire"],
     ["beetle_harvester_idle","beetle_harvester_move","beetle_harvester_mine","beetle_harvester_full","beetle_harvester_dump","beetle_harvester_wreck"]],
 2: [["treant_idle","treant_walk","treant_laser","treant_rooted_hive"],
     ["worker_bee_idle","worker_bee_jet","worker_bee_mine","worker_bee_zap","worker_bee_dead"],
     ["drone_bee_idle","drone_bee_acid","drone_bee_weld","drone_bee_cell"]],
 3: [["factory_a_pad","factory_a_frame","factory_a_built","factory_a_burning","factory_a_ruin"],
     ["factory_b_pad","factory_b_frame","factory_b_built","factory_b_burning","factory_b_ruin"],
     ["grove_seed","grove_sprout","grove_hive","grove_burning","grove_stump"]],
 4: [["tile_ice_a","tile_cobble_a","tile_snowcliff_a","tile_glowmoss2_a","tile_dirt_a"],
     ["tile_ice_b","tile_cobble_b","tile_snowcliff_b","tile_glowmoss2_b","tile_dirt_b"],
     ["ore_full","ore_half","ore_low","scrap_full","scrap_half","scrap_low"],
     ["acid_vent_full","acid_vent_half","acid_crystal","ice_rock_a","glow_fungus","ice_rock_b"]],
 5: [["fx_gatling_muzzle","fx_fireball_arc","fx_ice_cannon","fx_drill_gun"],
     ["fx_gatling_flash","fx_bullet","fx_bullet_impact","fx_fireball","fx_fire_splash","fx_fire_puddle",
      "fx_ice_bolt","fx_ice_spike","fx_ice_ring","fx_smoke_puff","fx_spark","fx_drill_debris"],
     ["fx_tree_laser","fx_chain_lightning","fx_acid_pod_arc","fx_acid_hose"],
     ["fx_laser_segment","fx_acid_splash","fx_acid_puddle","fx_lightning_a","fx_lightning_ring","fx_lightning_burst",
      "fx_acid_pod","fx_acid_pod_burst","fx_acid_cloud","fx_hose_spray","fx_acid_star"],
     ["fx_explode_1","fx_explode_2","fx_explode_3","fx_explode_4","fx_explode_5",
      "fx_acidburst_1","fx_acidburst_2","fx_acidburst_3","fx_acidburst_4","fx_scorch_1","fx_scorch_2","fx_scorch_3"]],
 6: [["tower_gatling","tower_railgun","tower_mortar","tower_radar","tower_tesla"],
     ["tower_tree_crystal","tower_tree_lightning","tower_tree_acid","tower_tree_solar","tower_tree_hive"]],
 7: [["tile_jungle_a","tile_rootmud_a","tile_river_a","tile_cliff_a","tile_glowmoss_a"],
     ["tile_jungle_b","tile_rootmud_b","tile_river_b","tile_cliff_b","tile_glowmoss_b"],
     ["prop_tree_canopy","prop_tree_vine","prop_tree_small","prop_palms","prop_fern","prop_monstera"],
     ["prop_mushrooms_glow","prop_pitcher_plant","prop_glow_flower","prop_ruins","prop_log","prop_roots"]],
}
DIL = {5: 5}
def comps(a, dil):
    d = cv2.dilate(a, np.ones((dil, dil), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(d, 8)
    return [list(map(int, st[i][:4])) for i in range(1, n) if st[i][4] >= 60]
def union(a, b):
    x0, y0 = min(a[0], b[0]), min(a[1], b[1]); x1 = max(a[0]+a[2], b[0]+b[2]); y1 = max(a[1]+a[3], b[1]+b[3])
    return [x0, y0, x1-x0, y1-y0]
def split_box(a, b, want):
    """split box b into `want` pieces at the widest empty column gaps."""
    x, y, w, h = b
    col = a[y:y+h, x:x+w].sum(axis=0) > 0
    gaps, i = [], 0
    while i < w:
        if not col[i]:
            j = i
            while j < w and not col[j]: j += 1
            if i > 0 and j < w: gaps.append((j-i, i, j))
            i = j
        else: i += 1
    if not gaps:  # touching: cut at the thinnest column in the middle 60%
        dens = a[y:y+h, x:x+w].sum(axis=0)
        lo, hi = int(w*0.2), int(w*0.8)
        c = lo + int(np.argmin(dens[lo:hi]))
        gaps = [(1, c, c)]
    gaps = sorted(sorted(gaps, reverse=True)[:want-1], key=lambda g: g[1])
    out, s = [], 0
    for _, i, j in gaps: out.append([x+s, y, i-s, h]); s = j
    out.append([x+s, y, w-s, h])
    res = []
    for bx in out:  # tighten vertically
        rows = np.where(a[bx[1]:bx[1]+bx[3], bx[0]:bx[0]+bx[2]].any(axis=1))[0]
        res.append([bx[0], bx[1]+int(rows[0]), bx[2], int(rows[-1]-rows[0]+1)])
    return res
def cut(sheet_no, path, outdir):
    im = np.array(Image.open(path).convert("RGBA"))
    a = (im[:, :, 3] > 20).astype(np.uint8)
    bs = comps(a, DIL.get(sheet_no, 9))
    big = [b for b in bs if b[2]*b[3] >= 2500]
    small = [b for b in bs if b[2]*b[3] < 2500]
    for s in small:  # stray particles (bees round the hive, sparks) join the nearest sprite
        cx, cy = s[0]+s[2]/2, s[1]+s[3]/2
        k = min(range(len(big)), key=lambda i: (big[i][0]+big[i][2]/2-cx)**2 + (big[i][1]+big[i][3]/2-cy)**2)
        big[k] = union(big[k], s)
    big.sort(key=lambda b: b[1]+b[3]/2)
    rows = []
    for b in big:
        cy = b[1]+b[3]/2
        if rows and abs(rows[-1][0]-cy) < 60: rows[-1][1].append(b)
        else: rows.append([cy, [b]])
    names = NAMES[sheet_no]
    if len(rows) != len(names): raise SystemExit(f"sheet{sheet_no}: {len(rows)} rows, expected {len(names)}")
    out = []
    for (_, r), want in zip(rows, names):
        r.sort(key=lambda b: b[0])
        while len(r) < len(want):  # two sprites touching: split the widest box at its column gaps
            k = max(range(len(r)), key=lambda i: r[i][2])
            parts = split_box(a, r[k], 2)
            if len(parts) < 2: break
            r[k:k+1] = parts
        if len(r) != len(want): raise SystemExit(f"sheet{sheet_no}: row has {len(r)} sprites, expected {len(want)}: {r}")
        for b, nm in zip(r, want):
            x, y, w, h = b
            Image.fromarray(im[y:y+h, x:x+w]).save(os.path.join(outdir, nm + ".png"))
            out.append({"name": nm, "sheet": sheet_no, "x": x, "y": y, "w": w, "h": h})
    return out
if __name__ == "__main__":
    src, outdir = sys.argv[1], sys.argv[2]
    os.makedirs(outdir, exist_ok=True)
    allsp = []
    for n in sorted(NAMES): allsp += cut(n, os.path.join(src, f"sheet{n}.png"), outdir)
    json.dump({"sprites": allsp}, open(os.path.join(outdir, "atlas.json"), "w"), indent=1)
    print(len(allsp), "sprites")
