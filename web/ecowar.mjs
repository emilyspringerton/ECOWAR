// ECOWAR -- the RTS. Industry against the Forest on an isometric map.
//
// Every rule (stats, damage, who beats whom, building and field stages, the Forest AI, the win check, the iso
// projection) is PARENA: stdlib/ecowar/rts_rules.prn, compiled to rules.wasm (scripts/build_rules_wasm.sh).
// This file is the host: it keeps the state, steps the world 20 times a second, finds paths, draws, and reads
// input. When it needs a decision it asks R.<rule>.

const TPS = 20, HW = 64, HH = 32, N = 26;     // ticks per second; half tile size in px; map is N x N tiles
const IND = 0, FOR = 1;
const K = { HARV: 0, SLED: 1, TANK: 2, FAC: 3, GAT: 4, MORT: 5, TES: 6, RAIL: 7,
            WORK: 8, DRONE: 9, TREANT: 10, GROVE: 11, ACID: 12, LIGHT: 13, CRYS: 14, HIVE: 15,
            ORE: 20, SCRAP: 21, ACRY: 22, FUNG: 23 };
const NAME = { 0: "Beetle harvester", 1: "Otter sled", 2: "Goose tank", 3: "Factory", 4: "Gatling", 5: "Mortar",
  6: "Tesla", 7: "Railgun", 8: "Worker bee", 9: "Drone bee", 10: "Treant", 11: "Grove", 12: "Acid tree",
  13: "Lightning tree", 14: "Crystal tree", 15: "Hive tree" };

let R;                       // the PARENA rules (wasm exports)
const IMG = {}, SZ = {};     // sprites
const b = (x) => !!x;

// ---------------------------------------------------------------------------------------------------- loading
async function loadRules() {
  const res = await fetch("rules.wasm");
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
  R = instance.exports;
}
async function loadSprites(progress) {
  const atlas = await (await fetch("sprites/atlas.json")).json();
  const names = Object.keys(atlas);
  let done = 0;
  await Promise.all(names.map((n) => new Promise((ok) => {
    const im = new Image();
    im.onload = im.onerror = () => { done++; progress(done / names.length); ok(); };
    im.src = "sprites/" + n + ".webp";
    IMG[n] = im; SZ[n] = atlas[n];
  })));
}

// ---------------------------------------------------------------------------------------------------- the map
// tiles: { spr, walk } ; industry holds the south-west, the forest the north-east, a river between them.
let tiles, props, fields;
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function makeMap(seed) {
  const r = rng(seed);
  tiles = []; props = []; fields = [];
  // patches: a handful of round blobs per side, so ice, cobble and moss come in clumps, not stripes
  const blobs = (n) => Array.from({ length: n }, () => [r() * N, r() * N, 1.5 + r() * 2.5]);
  const iceB = blobs(7), cobB = blobs(9), mossB = blobs(7), mudB = blobs(6);
  const inB = (bs, x, y) => bs.some(([bx, by, br]) => Math.hypot(x - bx, y - by) < br);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = x - y;                             // < 0: industry side, > 0: forest side
    const v = r() < 0.5 ? "_a" : "_b";
    let spr, walk = true;
    if (d === 0) spr = isFord(x, y) ? "tile_rootmud" + v : "tile_river" + v, walk = isFord(x, y);
    else if (d < 0) spr = (inB(iceB, x, y) ? "tile_ice" : inB(cobB, x, y) ? "tile_cobble" : "tile_dirt") + v;
    else spr = (inB(mossB, x, y) ? "tile_glowmoss" : inB(mudB, x, y) ? "tile_rootmud" : "tile_jungle") + v;
    tiles.push({ spr, walk });
  }
  // a few cliffs, away from bases and the fords
  for (const [x, y] of [[9, 3], [10, 3], [3, 9], [3, 10], [16, 22], [22, 16], [22, 17], [17, 22], [12, 6], [6, 12]]) {
    const t = tile(x, y); t.spr = (x > y ? "tile_cliff_" : "tile_snowcliff_") + (r() < 0.5 ? "a" : "b"); t.walk = false;
  }
  // resource fields: ore and scrap for the Industry, acid crystal and glow fungus for the Forest, one each mid
  for (const [k, x, y] of [[K.ORE, 2, 17], [K.ORE, 8, 23], [K.SCRAP, 4, 15], [K.ORE, 9, 15],
                           [K.ACRY, 17, 2], [K.ACRY, 23, 8], [K.FUNG, 15, 4], [K.ACRY, 15, 9]]) {
    fields.push({ kind: k, x: x + 0.5, y: y + 0.5, left: R.field_start(k), start: R.field_start(k) });
    tile(x, y).walk = false;
  }
  // forest-side props (they block feet, not wings)
  const fp = ["prop_tree_canopy", "prop_tree_vine", "prop_tree_small", "prop_palms", "prop_fern", "prop_monstera",
              "prop_mushrooms_glow", "prop_pitcher_plant", "prop_glow_flower", "prop_log", "prop_roots"];
  const ip = ["ice_rock_a", "ice_rock_b", "scrap_low"];
  for (let i = 0; i < 70; i++) {
    const x = (r() * N) | 0, y = (r() * N) | 0, d = x - y;
    if (Math.abs(d) < 2 || !tile(x, y).walk || nearBase(x, y) || x === y) continue;
    if (d > 0 && r() < 0.85) { props.push({ spr: fp[(r() * fp.length) | 0], x: x + 0.5, y: y + 0.5 }); tile(x, y).walk = false; }
    else if (d < 0 && r() < 0.25) { props.push({ spr: ip[(r() * ip.length) | 0], x: x + 0.5, y: y + 0.5 }); tile(x, y).walk = false; }
  }
  props.push({ spr: "prop_ruins", x: 12.5, y: 13.5 }); tile(12, 13).walk = false;
}
function isFord(x, y) { return x === 5 || x === 13 || x === 20; }
function nearBase(x, y) { return (Math.abs(x - 4) < 4 && Math.abs(y - 21) < 4) || (Math.abs(x - 21) < 4 && Math.abs(y - 4) < 4); }
function tile(x, y) { return tiles[y * N + x]; }
function walkable(x, y) { return x >= 0 && y >= 0 && x < N && y < N && tile(x, y).walk && !blockedBy(x, y); }
let blocked = new Set();
function blockedBy(x, y) { return blocked.has(y * N + x); }

// BFS on the tile grid (8 ways, no corner cutting); returns tile centres to walk through
function findPath(sx, sy, tx, ty) {
  sx |= 0; sy |= 0; tx = Math.max(0, Math.min(N - 1, tx | 0)); ty = Math.max(0, Math.min(N - 1, ty | 0));
  const goalOk = walkable(tx, ty);
  const prev = new Int32Array(N * N).fill(-1), start = sy * N + sx;
  prev[start] = start;
  const q = [start]; let best = start, bestD = 1e9;
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi], cx = c % N, cy = (c / N) | 0;
    const dd = Math.abs(cx - tx) + Math.abs(cy - ty);
    if (dd < bestD) { bestD = dd; best = c; }
    if (cx === tx && cy === ty) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const ni = ny * N + nx;
      if (prev[ni] !== -1) continue;
      const okHere = walkable(nx, ny) || (!goalOk && nx === tx && ny === ty);
      if (!okHere) continue;
      if (dx && dy && (!walkable(cx + dx, cy) || !walkable(cx, cy + dy))) continue;
      prev[ni] = c; q.push(ni);
    }
  }
  const end = prev[ty * N + tx] !== -1 && goalOk ? ty * N + tx : best;
  const path = [];
  for (let c = end; c !== start; c = prev[c]) path.push([(c % N) + 0.5, ((c / N) | 0) + 0.5]);
  return path.reverse();
}

// ---------------------------------------------------------------------------------------------------- world
let ents, shots, fx, credits, tick, nextId, queue, lastWave, over, sel, aiTimer;
function spawn(kind, team, x, y, built) {
  const e = { id: nextId++, kind, team, x, y, hp: R.kind_hp(kind), max: R.kind_hp(kind), cd: 0, path: [], goal: null,
              target: null, order: null, carry: 0, field: null, state: "idle", face: 1, built: built ? 100 : 0,
              buildT: 0, mineT: 0, spawnT: 0, hitT: 0, dead: false, deadT: 0 };
  ents.push(e);
  if (b(R.kind_is_building(kind))) blocked.add(((y | 0) * N) + (x | 0));
  return e;
}
function newGame() {
  ents = []; shots = []; fx = []; nextId = 1; tick = 0; lastWave = 0; over = 0; sel = []; aiTimer = 0;
  blocked = new Set();
  credits = [R.start_credits(), R.start_credits()];
  queue = [[], []];
  makeMap(1337);
  spawn(K.FAC, IND, 4.5, 21.5, true);
  spawn(K.GROVE, FOR, 21.5, 4.5, true);
  for (const [x, y] of [[6, 19.5], [6.6, 20.6]]) spawn(K.HARV, IND, x, y, true).state = "seek";
  for (const [x, y] of [[19.5, 6], [20.4, 6.8]]) spawn(K.WORK, FOR, x, y, true).state = "seek";
  spawn(K.SLED, IND, 7, 20, true);
  spawn(K.DRONE, FOR, 19, 7, true);
  cam.z = Math.min(W, H) < 600 ? 0.55 : 0.8;
  centerOn(6, 19.5);
}
const hq = (team) => ents.find((e) => !e.dead && b(R.kind_is_hq(e.kind)) && e.team === team);
const alive = (e) => e && !e.dead;
const dist = (a, c) => Math.hypot(a.x - c.x, a.y - c.y);
const isUnit = (e) => !b(R.kind_is_building(e.kind));

function step() {
  if (over) return;
  tick++;
  // production at each HQ
  for (const team of [IND, FOR]) {
    const h = hq(team), qu = queue[team];
    if (!h || !qu.length) continue;
    if (++h.buildT >= R.kind_build_ticks(qu[0])) {
      const k = qu.shift(); h.buildT = 0;
      const u = spawn(k, team, h.x + (team === IND ? 1.6 : -1.6), h.y + (team === IND ? -1.6 : 1.6), true);
      if (k === K.HARV || k === K.WORK) u.state = "seek";
      else { const rp = team === IND ? [7.5, 18.5] : [18.5, 7.5]; moveTo(u, rp[0] + Math.random(), rp[1] + Math.random()); }
    }
  }
  for (const e of ents) if (!e.dead) think(e);
  for (const s of shots) stepShot(s);
  shots = shots.filter((s) => !s.done);
  for (const f of fx) f.age++;
  fx = fx.filter((f) => f.age < f.life);
  for (const e of ents) if (e.dead) e.deadT++;
  ents = ents.filter((e) => !e.dead || e.deadT < (b(R.kind_is_building(e.kind)) ? 1e9 : 260));
  separate();
  if (++aiTimer >= 20) { aiTimer = 0; forestAI(); }
  const w = R.winner(hq(IND) ? hq(IND).hp : 0, hq(FOR) ? hq(FOR).hp : 0);
  if (w) { over = w; showOver(w); }
}

function moveTo(e, x, y) {
  e.goal = [x, y];
  e.path = R.kind_is_flying(e.kind) ? [[x, y]] : findPath(e.x, e.y, x, y);
  if (e.path.length) e.path[e.path.length - 1] = [x, y];
}
function walk(e) {
  if (!e.path.length) return false;
  const [px, py] = e.path[0], dx = px - e.x, dy = py - e.y, d = Math.hypot(dx, dy);
  const sp = R.kind_speed(e.kind) / 1000;
  if (Math.abs(dx - dy) > 0.01) e.face = (dx - dy) > 0 ? 1 : -1;   // screen x goes with (x - y)
  if (d <= sp) { e.x = px; e.y = py; e.path.shift(); }
  else { e.x += (dx / d) * sp; e.y += (dy / d) * sp; }
  return true;
}
function separate() {
  const us = ents.filter((e) => !e.dead && isUnit(e));
  for (let i = 0; i < us.length; i++) for (let j = i + 1; j < us.length; j++) {
    const a = us[i], c = us[j];
    if (b(R.kind_is_flying(a.kind)) !== b(R.kind_is_flying(c.kind))) continue;
    const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0.001 && d < 0.55) {
      const p = (0.55 - d) * 0.25, ox = (dx / d) * p, oy = (dy / d) * p;
      if (a.path.length === 0 || c.path.length === 0) {
        if (canStand(a, a.x - ox, a.y - oy)) { a.x -= ox; a.y -= oy; }
        if (canStand(c, c.x + ox, c.y + oy)) { c.x += ox; c.y += oy; }
      }
    }
  }
}
function canStand(e, x, y) { return b(R.kind_is_flying(e.kind)) || walkable(x | 0, y | 0); }

function enemiesOf(e) { return ents.filter((o) => !o.dead && o.team !== e.team && o.built >= 100 || (!o.dead && o.team !== e.team && b(R.kind_is_building(o.kind)))); }
function bestTarget(e, range) {
  let best = null, bs = -1e9;
  for (const o of ents) {
    if (o.dead || o.team === e.team) continue;
    const dx = Math.round((o.x - e.x) * 100), dy = Math.round((o.y - e.y) * 100);
    if (!b(R.in_range(dx, dy, range))) continue;
    const s = R.target_score(Math.round(Math.hypot(dx, dy)), o.hp, o.max, o.kind);
    if (s > bs) { bs = s; best = o; }
  }
  return best;
}
function inRange(e, o, r) { return b(R.in_range(Math.round((o.x - e.x) * 100), Math.round((o.y - e.y) * 100), r + (b(R.kind_is_building(o.kind)) ? 70 : 0))); }

function think(e) {
  const k = e.kind;
  if (e.cd > 0) e.cd--;
  if (e.hitT > 0) e.hitT--;
  if (b(R.kind_is_building(k))) {
    if (e.built < 100) { e.buildT++; e.built = Math.min(100, (e.buildT * 100 / R.kind_build_ticks(k)) | 0); return; }
    if (k === K.HIVE && ++e.spawnT >= R.hive_spawn_ticks()) {
      e.spawnT = 0;
      const u = spawn(K.DRONE, e.team, e.x - 0.8, e.y + 0.8, true);
      const rp = e.team === FOR ? [18.5, 7.5] : [7.5, 18.5]; moveTo(u, rp[0], rp[1]);
    }
    if (R.kind_damage(k) > 0) {
      const r = R.kind_range(k);
      const t = alive(e.target) && inRange(e, e.target, r) ? e.target : bestTarget(e, r);
      e.target = t;
      if (t && e.cd === 0) fire(e, t);
    }
    return;
  }
  if (k === K.HARV || k === K.WORK) return gatherer(e);
  // fighters: explicit target, else anything in sight, else walk the path (attack-move)
  const r = R.kind_range(k);
  if (e.order && !alive(e.order)) e.order = null;
  let t = e.order;
  if (!t) t = bestTarget(e, R.kind_sight(k));
  if (t) {
    if (inRange(e, t, r)) {
      e.path = []; e.state = "attack";
      if (Math.abs((t.x - e.x) - (t.y - e.y)) > 0.01) e.face = ((t.x - e.x) - (t.y - e.y)) > 0 ? 1 : -1;
      if (e.cd === 0) fire(e, t);
      return;
    }
    if (!e.chaseT || tick - e.chaseT > 15 || !e.path.length) { e.chaseT = tick; moveTo(e, t.x, t.y); }
  }
  e.state = walk(e) ? "move" : "idle";
}

function gatherer(e) {
  const home = hq(e.team);
  const cap = R.kind_carry(e.kind);
  if (e.state === "seek") {
    if (!e.field || e.field.left <= 0) {
      let best = null, bd = 1e9;
      for (const f of fields) if (f.left > 0 && b(R.can_harvest(e.kind, f.kind))) { const d = dist(e, f); if (d < bd) { bd = d; best = f; } }
      e.field = best;
      if (!best) { e.state = "idle"; return; }
      moveTo(e, best.x, best.y);
    }
    if (dist(e, e.field) < 1.25) { e.path = []; e.state = "mine"; }
    else if (!walk(e)) moveTo(e, e.field.x, e.field.y);
    return;
  }
  if (e.state === "mine") {
    if (!e.field || e.field.left <= 0) { e.state = e.carry ? "return" : "seek"; return; }
    if (++e.mineT >= R.harvest_ticks(e.kind)) { e.mineT = 0; e.carry++; e.field.left--; }
    if (e.carry >= cap) { e.state = "return"; if (home) moveTo(e, home.x, home.y); }
    return;
  }
  if (e.state === "return") {
    if (!home) { e.state = "idle"; return; }
    if (b(R.in_range(Math.round((home.x - e.x) * 100), Math.round((home.y - e.y) * 100), R.unload_range() + 60))) {
      credits[e.team] += e.carry; e.carry = 0; e.path = [];
      e.state = "seek"; if (e.field && e.field.left > 0) moveTo(e, e.field.x, e.field.y);
      if (e.team === IND) floatText(home, "+" + cap, "#ffd76a");
      return;
    }
    if (!walk(e)) moveTo(e, home.x, home.y);
    return;
  }
  if (e.state === "move") { if (!walk(e)) e.state = "idle"; return; }
}

// ---------------------------------------------------------------------------------------------------- weapons
const WEAPON = {
  1: { shot: "fx_bullet", speed: 0.6, hit: "fx_bullet_impact", flash: "fx_gatling_flash" },
  2: { shot: "fx_fireball", speed: 0.35, arc: 1.2, hit: "fx_fire_splash", boom: true },
  4: { shot: "fx_bullet", speed: 0.7, hit: "fx_bullet_impact", flash: "fx_gatling_flash" },
  5: { shot: "fx_fireball", speed: 0.25, arc: 2.6, hit: "fx_fire_splash", boom: true, scorch: true },
  6: { beam: "#9db8ff", zig: true, hit: "fx_lightning_burst" },
  7: { shot: "fx_ice_bolt", speed: 1.1, hit: "fx_ice_ring" },
  9: { shot: "fx_acid_pod", speed: 0.4, arc: 0.8, hit: "fx_acid_splash" },
  10: { beam: "#7dffcf", hit: "fx_spark" },
  12: { shot: "fx_acid_pod", speed: 0.3, arc: 2.0, hit: "fx_acid_splash", acid: true },
  13: { beam: "#c9a8ff", zig: true, hit: "fx_lightning_ring" },
  14: { beam: "#8ff6ff", hit: "fx_ice_ring" },
};
function fire(e, t) {
  e.cd = R.kind_cooldown(e.kind);
  const w = WEAPON[e.kind] || {};
  if (w.flash) addFx(w.flash, e.x, e.y, 6, 0.55, 1.0);
  if (w.beam) {
    addBeam(e, t, w);
    hit(e, t, w);
    let from = t, left = R.kind_chain(e.kind);
    const done = new Set([t.id]);
    while (left-- > 0) {           // arcs jump to the next enemy close by
      let nx = null, nd = 2.6;
      for (const o of ents) if (!o.dead && o.team !== e.team && !done.has(o.id) && dist(o, from) < nd) { nd = dist(o, from); nx = o; }
      if (!nx) break;
      addBeam(from, nx, w); hit(e, nx, w); done.add(nx.id); from = nx;
    }
    return;
  }
  shots.push({ from: e, kind: e.kind, team: e.team, x: e.x, y: e.y, sx: e.x, sy: e.y, t, tx: t.x, ty: t.y, w, p: 0,
               len: Math.max(0.3, dist(e, t)) });
}
function stepShot(s) {
  if (alive(s.t)) { s.tx = s.t.x; s.ty = s.t.y; }
  s.p += s.w.speed / s.len;
  if (s.p >= 1) {
    s.done = true;
    const splash = R.kind_splash(s.kind) / 100;
    if (splash > 0) {
      for (const o of ents) if (!o.dead && o.team !== s.team && Math.hypot(o.x - s.tx, o.y - s.ty) <= splash + (o === s.t ? 1 : 0))
        hit(s.from, o, s.w, o !== s.t);
    } else if (alive(s.t)) hit(s.from, s.t, s.w);
    if (s.w.hit) addFx(s.w.hit, s.tx, s.ty, 10, 0.9);
    if (s.w.boom) addAnim("fx_explode_", 5, s.tx, s.ty, 1.0);
    if (s.w.acid) { addAnim("fx_acidburst_", 4, s.tx, s.ty, 0.9); addFx("fx_acid_puddle", s.tx, s.ty, 120, 0.8, 1, true); }
    if (s.w.scorch) addFx("fx_scorch_1", s.tx, s.ty, 200, 0.8, 1, true);
    return;
  }
  s.x = s.sx + (s.tx - s.sx) * s.p; s.y = s.sy + (s.ty - s.sy) * s.p;
}
function hit(from, o, w, splashOnly) {
  if (o.dead) return;
  const dmg = R.hit_damage(from.kind, o.kind);
  o.hp -= splashOnly ? Math.max(1, (dmg * 0.6) | 0) : dmg;
  o.hitT = 4;
  if (o.hp <= 0) kill(o);
  else if (isUnit(o) && !o.order && o.team === FOR && alive(from)) o.order = from;   // the Forest strikes back
}
function kill(o) {
  o.dead = true; o.hp = 0; o.deadT = 0;
  if (b(R.kind_is_building(o.kind))) {
    blocked.delete(((o.y | 0) * N) + (o.x | 0));
    addAnim("fx_explode_", 5, o.x, o.y, 1.6); addFx("fx_scorch_3", o.x, o.y, 1e9, 1.3, 1, true);
  } else if (b(R.kind_is_flying(o.kind))) { addAnim("fx_acidburst_", 4, o.x, o.y, 0.7); }
  else { addAnim("fx_explode_", 5, o.x, o.y, 1.0); addFx("fx_scorch_2", o.x, o.y, 300, 0.8, 1, true); }
  sel = sel.filter((s) => s !== o);
}

// ---------------------------------------------------------------------------------------------------- effects
function addFx(spr, x, y, life, scale, alpha, ground) { fx.push({ spr, x, y, age: 0, life, scale: scale || 1, alpha: alpha || 1, ground }); }
function addAnim(prefix, frames, x, y, scale) { fx.push({ anim: prefix, frames, x, y, age: 0, life: frames * 4, scale }); }
function addBeam(a, c, w) { fx.push({ beam: true, ax: a.x, ay: a.y, aFly: b(R.kind_is_flying(a.kind || 0)), bx: c.x, by: c.y, bFly: b(R.kind_is_flying(c.kind)), color: w.beam, zig: w.zig, age: 0, life: 7 }); }
let texts = [];
function floatText(e, s, c) { texts.push({ x: e.x, y: e.y, s, c, age: 0 }); }

// ---------------------------------------------------------------------------------------------------- Forest AI
function forestAI() {
  const mine = ents.filter((e) => !e.dead && e.team === FOR);
  const n = (k) => mine.filter((e) => e.kind === k).length + queue[FOR].filter((q) => q === k).length;
  const towers = mine.filter((e) => b(R.kind_is_tower(e.kind))).length;
  const pick = R.forest_next_build(credits[FOR], n(K.WORK), n(K.DRONE), n(K.TREANT), towers, n(K.HIVE), tick);
  if (pick >= 0 && credits[FOR] >= R.kind_cost(pick)) {
    if (b(R.kind_is_tower(pick))) { const spot = findTowerSpot(FOR); if (spot) { credits[FOR] -= R.kind_cost(pick); spawn(pick, FOR, spot[0], spot[1], false); } }
    else if (queue[FOR].length < 2) { credits[FOR] -= R.kind_cost(pick); queue[FOR].push(pick); }
  }
  const army = mine.filter((e) => e.kind === K.DRONE || e.kind === K.TREANT);
  if (b(R.forest_attack_now(army.length, tick, lastWave))) {
    lastWave = tick;
    const h = hq(IND);
    if (h) for (const u of army) { u.order = null; moveTo(u, h.x + Math.random() - 0.5, h.y + Math.random() - 0.5); }
    banner("The Forest is coming.");
  }
}
function findTowerSpot(team) {
  const own = ents.filter((e) => !e.dead && e.team === team && b(R.kind_is_building(e.kind)));
  for (let tries = 0; tries < 60; tries++) {
    const o = own[(Math.random() * own.length) | 0];
    const a = Math.random() * Math.PI * 2, d = 2 + Math.random() * 3.5;
    const x = Math.floor(o.x + Math.cos(a) * d) + 0.5, y = Math.floor(o.y + Math.sin(a) * d) + 0.5;
    if (placeCheck(team, x, y)) return [x, y];
  }
  return null;
}
function placeCheck(team, x, y) {
  const tx = x | 0, ty = y | 0;
  if (tx < 0 || ty < 0 || tx >= N || ty >= N) return false;
  let own = 1e9, any = 1e9;
  for (const e of ents) {
    if (e.dead) continue;
    const d = Math.round(Math.hypot(e.x - x, e.y - y) * 100);
    if (e.team === team && b(R.kind_is_building(e.kind))) own = Math.min(own, d);
    if (!isUnit(e)) any = Math.min(any, d);
  }
  for (const f of fields) any = Math.min(any, Math.round(Math.hypot(f.x - x, f.y - y) * 100));
  return b(R.place_ok(own, any, walkable(tx, ty) ? 1 : 0));
}

// ---------------------------------------------------------------------------------------------------- drawing
let cv, cx, W = 0, H = 0, dpr = 1, cam = { x: 0, y: 0, z: 0.8 };
function iso(x, y) { return [R.iso_x(Math.round(x * 100), Math.round(y * 100), HW), R.iso_y(Math.round(x * 100), Math.round(y * 100), HH)]; }
function toScreen(x, y) { const [ix, iy] = iso(x, y); return [(ix - cam.x) * cam.z + W / 2, (iy - cam.y) * cam.z + H / 2]; }
function toWorld(sx, sy) {
  const ix = (sx - W / 2) / cam.z + cam.x, iy = (sy - H / 2) / cam.z + cam.y;
  return [(ix / HW + iy / HH) / 2, (iy / HH - ix / HW) / 2];
}
function centerOn(x, y) { const [ix, iy] = iso(x, y); cam.x = ix; cam.y = iy; }

const HEIGHT = { 0: 64, 1: 66, 2: 82, 3: 150, 4: 128, 5: 118, 6: 128, 7: 128, 8: 58, 9: 58, 10: 112, 11: 150, 12: 120, 13: 124, 14: 124, 15: 128 };
function sprFor(e) {
  const k = e.kind;
  if (b(R.kind_is_building(k))) {
    const st = R.building_stage(e.built, (e.hp * 100 / e.max) | 0, e.dead ? 0 : 1);
    if (b(R.kind_is_hq(k))) return (k === K.FAC ? ["factory_a_pad", "factory_a_frame", "factory_a_built", "factory_a_burning", "factory_a_ruin"]
                                               : ["grove_seed", "grove_sprout", "grove_hive", "grove_burning", "grove_stump"])[st];
    if (st === 4) return k < 8 ? "factory_b_ruin" : "grove_stump";
    if (st <= 1) return k < 8 ? (st ? "factory_b_frame" : "factory_b_pad") : (st ? "grove_sprout" : "grove_seed");
    return { 4: "tower_gatling", 5: "tower_mortar", 6: "tower_tesla", 7: "tower_railgun", 12: "tower_tree_acid",
             13: "tower_tree_lightning", 14: "tower_tree_crystal", 15: "tower_tree_hive" }[k];
  }
  const f = ((tick / 6) | 0) % 2;
  if (e.dead) return { 0: "beetle_harvester_wreck", 8: "worker_bee_dead", 9: "worker_bee_dead" }[k] || null;
  if (k === K.HARV) return e.state === "mine" ? "beetle_harvester_mine" : e.carry > 0 ? "beetle_harvester_full" : e.state === "idle" ? "beetle_harvester_idle" : "beetle_harvester_move";
  if (k === K.WORK) return e.state === "mine" ? "worker_bee_mine" : e.path.length ? "worker_bee_jet" : "worker_bee_idle";
  if (k === K.SLED) return e.state === "attack" ? "otter_sled_fire" : e.state === "move" ? (f ? "otter_sled_move" : "otter_sled_turn") : "otter_sled_idle";
  if (k === K.TANK) return e.state === "attack" ? "goose_tank_drill" : e.state === "move" ? "goose_tank_move" : "goose_tank_idle";
  if (k === K.DRONE) return e.state === "attack" ? "drone_bee_acid" : "drone_bee_idle";
  if (k === K.TREANT) return e.state === "attack" ? "treant_laser" : e.state === "move" ? (f ? "treant_walk" : "treant_idle") : "treant_idle";
}
function drawSprite(name, x, y, height, opt = {}) {
  const im = IMG[name]; if (!im || !im.complete || !SZ[name]) return;
  const [w0, h0] = SZ[name], s = (height / h0) * cam.z, w = w0 * s, h = h0 * s;
  let [sx, sy] = toScreen(x, y);
  sy -= (opt.lift || 0) * cam.z;
  if (sx < -w || sx > W + w || sy < -h || sy > H + h * 2) return;
  cx.save();
  if (opt.alpha != null) cx.globalAlpha = opt.alpha;
  cx.translate(sx, sy);
  if (opt.flip) cx.scale(-1, 1);
  if (opt.center) cx.drawImage(im, -w / 2, -h / 2, w, h); else cx.drawImage(im, -w / 2, -h * 0.88, w, h);
  cx.restore();
}

function render() {
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.fillStyle = "#0d1410"; cx.fillRect(0, 0, W, H);
  // tiles, back to front
  const tw = 2 * HW * cam.z;
  for (let s = 0; s < 2 * N - 1; s++) for (let x = Math.max(0, s - N + 1); x <= Math.min(N - 1, s); x++) {
    const y = s - x, t = tile(x, y), im = IMG[t.spr]; if (!im || !SZ[t.spr]) continue;
    const [sx, sy] = toScreen(x, y);
    if (sx < -tw || sx > W + tw || sy < -tw || sy > H + tw) continue;
    const [w0, h0] = SZ[t.spr], sc = tw / w0;
    cx.drawImage(im, sx - tw / 2, sy - 2 * cam.z, tw, h0 * sc);
  }
  // ground marks
  for (const f of fx) if (f.ground) drawSprite(f.spr, f.x, f.y, 52 * f.scale, { center: true, alpha: Math.min(1, (f.life - f.age) / 40) * 0.85 });
  // placement ghost
  if (placing != null && hover) {
    const ok = placeCheck(IND, hover[0], hover[1]);
    const [sx, sy] = toScreen(hover[0], hover[1]);
    cx.fillStyle = ok ? "rgba(90,255,140,.25)" : "rgba(255,70,70,.3)";
    diamond(sx, sy, HW * cam.z, HH * cam.z); cx.fill();
    drawSprite(sprFor({ kind: placing, built: 100, hp: 1, max: 1 }), hover[0], hover[1], HEIGHT[placing], { alpha: 0.55 });
    ringRange(hover[0], hover[1], R.kind_range(placing) / 100, ok ? "rgba(140,255,170,.5)" : "rgba(255,120,120,.5)");
  }
  // selection rings
  for (const e of sel) if (!e.dead) {
    const [sx, sy] = toScreen(e.x, e.y);
    cx.strokeStyle = "#7dff9a"; cx.lineWidth = 2;
    cx.beginPath(); cx.ellipse(sx, sy, 26 * cam.z * (isUnit(e) ? 1 : 1.8), 13 * cam.z * (isUnit(e) ? 1 : 1.8), 0, 0, Math.PI * 2); cx.stroke();
    if (!isUnit(e) && R.kind_range(e.kind)) ringRange(e.x, e.y, R.kind_range(e.kind) / 100, "rgba(140,255,170,.35)");
  }
  // objects, back to front
  const objs = [];
  for (const p of props) objs.push({ d: p.x + p.y, draw: () => drawSprite(p.spr, p.x, p.y, p.spr.startsWith("prop_tree") || p.spr === "prop_palms" ? 120 : 64) });
  for (const f of fields) {
    const st = R.field_stage(f.left, f.start); if (st < 0) continue;
    const base = { 20: "ore_", 21: "scrap_", 22: null, 23: null }[f.kind];
    const name = base ? base + ["full", "half", "low"][st] : f.kind === K.ACRY ? (st < 2 ? "acid_crystal" : "acid_vent_half") : "glow_fungus";
    objs.push({ d: f.x + f.y, draw: () => drawSprite(name, f.x, f.y, f.kind === K.ACRY || f.kind === K.FUNG ? 70 - st * 8 : 76) });
  }
  for (const e of ents) {
    const name = sprFor(e); if (!name) continue;
    const fly = b(R.kind_is_flying(e.kind)) && !e.dead;
    objs.push({ d: e.x + e.y + (fly ? 0.5 : 0), draw: () => {
      if (fly) { const [sx, sy] = toScreen(e.x, e.y); cx.fillStyle = "rgba(0,0,0,.28)"; cx.beginPath(); cx.ellipse(sx, sy, 14 * cam.z, 6 * cam.z, 0, 0, Math.PI * 2); cx.fill(); }
      const bob = fly ? 34 + Math.sin((tick + e.id * 7) * 0.25) * 3 : 0;
      drawSprite(name, e.x, e.y, HEIGHT[e.kind], { flip: isUnit(e) && e.face < 0, lift: bob, alpha: e.dead && isUnit(e) ? Math.max(0, 1 - e.deadT / 260) : e.hitT ? 0.7 : 1 });
      if (!e.dead && (e.hp < e.max || sel.includes(e))) hpBar(e, bob);
      if (!e.dead && b(R.kind_is_building(e.kind)) && e.built < 100) progressBar(e, e.built / 100);
      if (!e.dead && b(R.kind_is_hq(e.kind)) && queue[e.team].length) progressBar(e, e.buildT / R.kind_build_ticks(queue[e.team][0]), "#ffd76a");
    } });
  }
  for (const s of shots) objs.push({ d: s.x + s.y + 1, draw: () => {
    const arc = s.w.arc ? Math.sin(s.p * Math.PI) * s.w.arc * 40 : 0;
    drawSprite(s.w.shot, s.x, s.y, s.kind === K.MORT || s.kind === K.TANK ? 30 : 22, { center: true, lift: 30 + arc });
  } });
  objs.sort((a, c) => a.d - c.d);
  for (const o of objs) o.draw();
  // effects
  for (const f of fx) {
    if (f.ground) continue;
    if (f.beam) { drawBeam(f); continue; }
    if (f.anim) { const fr = R.fx_frame(f.age, f.frames); if (fr >= 0) drawSprite(f.anim + (fr + 1), f.x, f.y, 70 * f.scale, { center: true, lift: 26 }); continue; }
    drawSprite(f.spr, f.x, f.y, 40 * f.scale, { center: true, lift: 30, alpha: f.alpha * (1 - f.age / f.life) });
  }
  for (const t of texts) {
    const [sx, sy] = toScreen(t.x, t.y);
    cx.globalAlpha = Math.max(0, 1 - t.age / 40); cx.fillStyle = t.c; cx.font = `bold ${Math.round(15 * cam.z + 4)}px system-ui`;
    cx.textAlign = "center"; cx.fillText(t.s, sx, sy - (110 + t.age) * cam.z); cx.globalAlpha = 1;
    t.age++;
  }
  texts = texts.filter((t) => t.age < 40);
}
function diamond(sx, sy, hw, hh) { cx.beginPath(); cx.moveTo(sx, sy - hh); cx.lineTo(sx + hw, sy); cx.lineTo(sx, sy + hh); cx.lineTo(sx - hw, sy); cx.closePath(); }
function ringRange(x, y, r, c) { const [sx, sy] = toScreen(x, y); cx.strokeStyle = c; cx.lineWidth = 1.5; cx.setLineDash([6, 6]); cx.beginPath(); cx.ellipse(sx, sy, r * HW * 1.414 * cam.z, r * HH * 1.414 * cam.z, 0, 0, Math.PI * 2); cx.stroke(); cx.setLineDash([]); }
function hpBar(e, lift) {
  const [sx, sy] = toScreen(e.x, e.y), w = (isUnit(e) ? 40 : 70) * cam.z, y = sy - ((HEIGHT[e.kind] * 0.95) + lift) * cam.z;
  cx.fillStyle = "rgba(0,0,0,.6)"; cx.fillRect(sx - w / 2 - 1, y - 1, w + 2, 6);
  const p = Math.max(0, e.hp / e.max);
  cx.fillStyle = e.team === IND ? (p > 0.35 ? "#ffb13b" : "#ff5a3b") : (p > 0.35 ? "#6dff7a" : "#ff5a3b");
  cx.fillRect(sx - w / 2, y, w * p, 4);
}
function progressBar(e, p, c) {
  const [sx, sy] = toScreen(e.x, e.y), w = 70 * cam.z, y = sy + 14 * cam.z;
  cx.fillStyle = "rgba(0,0,0,.6)"; cx.fillRect(sx - w / 2 - 1, y - 1, w + 2, 6);
  cx.fillStyle = c || "#8fd3ff"; cx.fillRect(sx - w / 2, y, w * Math.min(1, p), 4);
}
function drawBeam(f) {
  const [ax, ay0] = toScreen(f.ax, f.ay), [bx, by0] = toScreen(f.bx, f.by);
  const ay = ay0 - (f.aFly ? 60 : 70) * cam.z, by = by0 - (f.bFly ? 50 : 30) * cam.z;
  const a = 1 - f.age / f.life;
  cx.save(); cx.globalCompositeOperation = "lighter";
  for (const [lw, al] of [[9, 0.25], [4, 0.6], [1.6, 1]]) {
    cx.strokeStyle = f.color; cx.globalAlpha = a * al; cx.lineWidth = lw * cam.z;
    cx.beginPath(); cx.moveTo(ax, ay);
    if (f.zig) { const n = 7; for (let i = 1; i < n; i++) { const t = i / n; cx.lineTo(ax + (bx - ax) * t + (Math.random() - 0.5) * 18 * cam.z, ay + (by - ay) * t + (Math.random() - 0.5) * 18 * cam.z); } }
    cx.lineTo(bx, by); cx.stroke();
  }
  cx.restore();
}

// ---------------------------------------------------------------------------------------------------- input + UI
let placing = null, hover = null;
function pickAt(sx, sy) {
  let best = null, bd = 1e9;
  for (const e of ents) {
    if (e.dead) continue;
    const [ex, ey] = toScreen(e.x, e.y), lift = b(R.kind_is_flying(e.kind)) ? 34 : 0;
    const h = HEIGHT[e.kind] * cam.z, cyy = ey - (h * 0.45) - lift * cam.z;
    const d = Math.hypot(sx - ex, (sy - cyy) * 0.8);
    if (d < Math.max(28, h * 0.5) && d < bd) { bd = d; best = e; }
  }
  return best;
}
function fieldAt(x, y) { return fields.find((f) => f.left > 0 && Math.hypot(f.x - x, f.y - y) < 0.8); }
function tap(sx, sy) {
  if (over) return;
  const [wx, wy] = toWorld(sx, sy);
  if (placing != null) {
    const x = Math.floor(wx) + 0.5, y = Math.floor(wy) + 0.5;
    if (placeCheck(IND, x, y) && credits[IND] >= R.kind_cost(placing)) {
      credits[IND] -= R.kind_cost(placing); spawn(placing, IND, x, y, false);
      if (!shiftHeld) placing = null;
    } else toast(credits[IND] < R.kind_cost(placing) ? "Not enough credits" : "Can't build there");
    updateUI(); return;
  }
  const e = pickAt(sx, sy);
  const mine = sel.filter((u) => !u.dead && isUnit(u));
  if (e && e.team === IND) { sel = [e]; updateUI(); return; }
  if (mine.length) {
    const fl = fieldAt(wx, wy);
    for (const u of mine) {
      if (e && e.team !== IND) { u.order = e; moveTo(u, e.x, e.y); }
      else if (fl && (u.kind === K.HARV) && b(R.can_harvest(u.kind, fl.kind))) { u.field = fl; u.state = "seek"; moveTo(u, fl.x, fl.y); }
      else {
        u.order = null;
        const o = mine.length > 1 ? [(Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2] : [0, 0];
        moveTo(u, wx + o[0], wy + o[1]);
        if (u.kind === K.HARV) u.state = "move";
      }
    }
    const [mx, my] = [sx, sy]; ping(mx, my, e && e.team !== IND ? "#ff6b5b" : "#7dff9a");
    return;
  }
  sel = []; updateUI();
}
let pings = [];
function ping(x, y, c) { pings.push({ x, y, c, t: 0 }); }

let shiftHeld = false;
function setupInput() {
  const pts = new Map(); let downAt = null, moved = false, pinch0 = 0, z0 = 1, box = null;
  cv.addEventListener("pointerdown", (ev) => {
    cv.setPointerCapture(ev.pointerId); pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (pts.size === 1) { downAt = [ev.clientX, ev.clientY, cam.x, cam.y]; moved = false; box = ev.shiftKey ? [ev.clientX, ev.clientY, ev.clientX, ev.clientY] : null; }
    if (pts.size === 2) { const [a, c] = [...pts.values()]; pinch0 = Math.hypot(a[0] - c[0], a[1] - c[1]); z0 = cam.z; }
  });
  cv.addEventListener("pointermove", (ev) => {
    hover = (() => { const [x, y] = toWorld(ev.clientX, ev.clientY); return [Math.floor(x) + 0.5, Math.floor(y) + 0.5]; })();
    if (!pts.has(ev.pointerId)) return;
    pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (pts.size === 2) { const [a, c] = [...pts.values()]; const d = Math.hypot(a[0] - c[0], a[1] - c[1]); cam.z = clampZ(z0 * d / Math.max(1, pinch0)); moved = true; return; }
    if (!downAt) return;
    const dx = ev.clientX - downAt[0], dy = ev.clientY - downAt[1];
    if (Math.hypot(dx, dy) > 9) moved = true;
    if (box) { box[2] = ev.clientX; box[3] = ev.clientY; return; }
    if (moved) { cam.x = downAt[2] - dx / cam.z; cam.y = downAt[3] - dy / cam.z; }
  });
  const up = (ev) => {
    const was = pts.has(ev.pointerId); pts.delete(ev.pointerId);
    if (!was) return;
    if (box && moved) {
      const [x0, y0, x1, y1] = box;
      sel = ents.filter((e) => !e.dead && e.team === IND && isUnit(e) && (() => { const [sx, sy] = toScreen(e.x, e.y); return sx >= Math.min(x0, x1) && sx <= Math.max(x0, x1) && sy >= Math.min(y0, y1) - 40 && sy <= Math.max(y0, y1) + 40; })());
      updateUI();
    } else if (!moved && pts.size === 0 && downAt) tap(ev.clientX, ev.clientY);
    if (pts.size === 0) { downAt = null; box = null; }
  };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", (ev) => { ev.preventDefault(); cam.z = clampZ(cam.z * (ev.deltaY < 0 ? 1.1 : 0.9)); }, { passive: false });
  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Shift") shiftHeld = true;
    if (ev.key === "Escape") { placing = null; sel = []; updateUI(); }
    const pan = 60 / cam.z;
    if (ev.key === "ArrowLeft" || ev.key === "a") cam.x -= pan; if (ev.key === "ArrowRight" || ev.key === "d") cam.x += pan;
    if (ev.key === "ArrowUp" || ev.key === "w") cam.y -= pan; if (ev.key === "ArrowDown" || ev.key === "s") cam.y += pan;
  });
  window.addEventListener("keyup", (ev) => { if (ev.key === "Shift") shiftHeld = false; });
  drawBox = () => { if (box && moved) { cx.strokeStyle = "#7dff9a"; cx.lineWidth = 1; cx.strokeRect(Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.abs(box[2] - box[0]), Math.abs(box[3] - box[1])); } };
}
let drawBox = () => {};
const clampZ = (z) => Math.max(0.35, Math.min(1.8, z));

const TRAIN = [K.HARV, K.SLED, K.TANK], TOWERS = [K.GAT, K.MORT, K.TES, K.RAIL];
const ICON = { 0: "beetle_harvester_idle", 1: "otter_sled_idle", 2: "goose_tank_idle", 4: "tower_gatling", 5: "tower_mortar", 6: "tower_tesla", 7: "tower_railgun" };
function buildUI() {
  const bar = document.getElementById("bar"); bar.innerHTML = "";
  const mk = (k, kindLabel) => {
    const btn = document.createElement("button"); btn.className = "act"; btn.dataset.k = k;
    btn.innerHTML = `<img src="sprites/${ICON[k]}.webp" alt=""><span class="nm">${NAME[k]}</span><span class="cost">${R.kind_cost(k)}</span><span class="q"></span>`;
    btn.title = `${kindLabel} ${NAME[k]}: ${R.kind_cost(k)} credits`;
    btn.onclick = () => {
      if (TRAIN.includes(k)) {
        if (credits[IND] < R.kind_cost(k)) return toast("Not enough credits");
        if (queue[IND].length >= 5) return toast("Queue full");
        credits[IND] -= R.kind_cost(k); queue[IND].push(k);
      } else { placing = placing === k ? null : k; if (placing != null) toast("Tap near your base to build"); }
      updateUI();
    };
    bar.appendChild(btn);
  };
  TRAIN.forEach((k) => mk(k, "Train")); const sp = document.createElement("div"); sp.className = "sep"; bar.appendChild(sp); TOWERS.forEach((k) => mk(k, "Build"));
  document.getElementById("army").onclick = () => { sel = ents.filter((e) => !e.dead && e.team === IND && (e.kind === K.SLED || e.kind === K.TANK)); updateUI(); if (!sel.length) toast("No fighters yet"); };
  document.getElementById("home").onclick = () => { const h = hq(IND); if (h) centerOn(h.x, h.y); };
  document.getElementById("zin").onclick = () => { cam.z = clampZ(cam.z * 1.2); };
  document.getElementById("zout").onclick = () => { cam.z = clampZ(cam.z / 1.2); };
  document.getElementById("again").onclick = () => { document.getElementById("over").hidden = true; newGame(); updateUI(); };
}
function updateUI() {
  document.getElementById("cr").textContent = credits[IND];
  for (const btn of document.querySelectorAll("#bar .act")) {
    const k = +btn.dataset.k;
    btn.classList.toggle("poor", credits[IND] < R.kind_cost(k));
    btn.classList.toggle("on", placing === k);
    const q = queue[IND].filter((x) => x === k).length;
    btn.querySelector(".q").textContent = q ? "×" + q : "";
  }
  const info = document.getElementById("info");
  const s = sel.filter((e) => !e.dead);
  if (!s.length) info.textContent = placing != null ? `Placing ${NAME[placing]} (tap a green tile)` : "Tap a unit, then tap where to go. Drag to look around.";
  else if (s.length === 1) { const e = s[0]; info.textContent = `${NAME[e.kind]} · ${Math.max(0, e.hp)}/${e.max}` + (e.kind === K.HARV ? ` · carrying ${e.carry}` : ""); }
  else info.textContent = `${s.length} units selected`;
}
let toastT = 0;
function toast(s) { const t = document.getElementById("toast"); t.textContent = s; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 1500); }
function banner(s) { toast(s); }
function showOver(w) {
  const o = document.getElementById("over"); o.hidden = false;
  o.querySelector("h2").textContent = w === 1 ? "The grove burns." : "The factory falls.";
  o.querySelector("p").textContent = w === 1 ? "Industry wins." : "The Forest wins.";
}

// ---------------------------------------------------------------------------------------------------- main
function resize() { dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px"; }
export async function main() {
  cv = document.getElementById("cv"); cx = cv.getContext("2d");
  resize(); addEventListener("resize", resize);
  const load = document.getElementById("load"), barEl = load.querySelector("i");
  await loadRules();
  await loadSprites((p) => { barEl.style.width = Math.round(p * 100) + "%"; });
  load.hidden = true;
  newGame(); buildUI(); setupInput(); updateUI();
  let acc = 0, last = performance.now(), uiT = 0;
  const frame = (now) => {
    acc += Math.min(250, now - last); last = now;
    while (acc >= 1000 / TPS) { step(); acc -= 1000 / TPS; }
    render(); drawBox();
    for (const p of pings) { cx.strokeStyle = p.c; cx.globalAlpha = 1 - p.t / 18; cx.lineWidth = 2; cx.beginPath(); cx.ellipse(p.x, p.y, 8 + p.t * 1.5, 4 + p.t * 0.75, 0, 0, Math.PI * 2); cx.stroke(); cx.globalAlpha = 1; p.t++; }
    pings = pings.filter((p) => p.t < 18);
    if (now - uiT > 200) { uiT = now; updateUI(); const fh = hq(FOR); document.getElementById("ehp").textContent = fh ? Math.max(0, fh.hp) : 0; document.getElementById("clock").textContent = Math.floor(tick / TPS / 60) + ":" + String(Math.floor(tick / TPS) % 60).padStart(2, "0"); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
// debug/test hook: fast-forward and inspect (used by the headless smoke test)
if (typeof window !== "undefined") window.__eco = { run: (n) => { for (let i = 0; i < n && !over; i++) step(); return { tick, over, credits: credits.slice(), units: ents.filter((e) => !e.dead).map((e) => e.kind) }; }, centerOn: (x, y) => centerOn(x, y), zoom: (z) => { cam.z = z; },
  place: (k, x, y) => { if (placeCheck(IND, x, y) && credits[IND] >= R.kind_cost(k)) { credits[IND] -= R.kind_cost(k); spawn(k, IND, x, y, false); return true; } return false; },
  train: (k) => { if (credits[IND] >= R.kind_cost(k) && queue[IND].length < 5) { credits[IND] -= R.kind_cost(k); queue[IND].push(k); return true; } return false; },
  attack: () => { const h = hq(FOR); for (const u of ents) if (!u.dead && u.team === IND && (u.kind === K.SLED || u.kind === K.TANK)) moveTo(u, h.x, h.y); } };
