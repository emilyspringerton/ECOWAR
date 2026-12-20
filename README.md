# ECOWAR

A hard fork of REDGARDEN, full history preserved, diverging forward from here as its own project
— same real precedent `shankpit-460` already established for `SHANKPIT`.

## ECOWAR RTS — Industry vs Forest (web, 2026-12-20)

A real-time strategy game in an isometric view, playable in a browser on tablet, phone or desktop. **Industry** (beetle harvesters,
otter sleds, goose tanks, gatling/mortar/tesla/railgun towers) fights **the Forest** (worker bees, acid drones, treants, crystal/
lightning/acid/solar/hive trees). Both sides mine their own resource (ore and scrap / acid crystals and glow fungus), train units at
their HQ, and build towers. The Forest is played by an AI. You win by burning the Grove; you lose when the Factory falls.

- **Rules are PARENA.** Every number and decision rule (hp, speed, range, damage and the counters between unit types, costs, build
  times, harvest timings, which unit trains where, tower placement, which art stage a building or field shows, the Forest AI's
  build order and when it attacks, who has won) lives in `PARENA/stdlib/ecowar/rts_rules.prn`. That file is compiled to
  `web/rules.wasm` (3.7 KB) by `scripts/build_rules_wasm.sh`, which also runs `web/rules_test.mjs`.
- **The client is JS + canvas** (`web/index.html`, `web/ecowar.mjs`): map, pathing, movement, projectiles, rendering and input.
  It asks the wasm for every rule.
- **The art** is the founder's 7 sprite sheets (`assets/ecowar_art/sheets/`), cut into 139 named sprites by
  `scripts/cut_art_sheets.py` (`assets/ecowar_art/sprites/` + `atlas.json`) and turned into web sprites by `scripts/build_web_sprites.py`.

Run it: `cd web && python3 -m http.server 8765`, open http://localhost:8765. Rebuild the rules after changing the `.prn`:
`PARENA_ROOT=../PARENA bash scripts/build_rules_wasm.sh`.

Controls: tap a unit then tap the ground to move it or an enemy to attack; drag to pan; shift-drag (desktop) to box-select; pinch or
wheel to zoom; *Army* selects all fighters, *Base* jumps home. Tap a tower button, then a tile, to build.

Honest status: tested headless (Playwright) on desktop and phone viewports, no page errors. Without input the Forest wins at about
3:20. A scripted defend-then-push player wins at 7:31. Not yet hand-played on a real tablet. Single player vs AI only. No
multiplayer, no fog of war, no sound, one map (seeded). It is separate from the C/SDL2 arena below, which is unchanged.

## What this is (current, 2026-08-27 — supersedes the 2026-08-20 scoping below)

Founder real-time, this session: "ok start working on ecowar in the redgarden repo" → "we need
separate bot pool 1v1 separate matchmaking separate client and server separate artifacts
everything we need 16 hallucinated cards from tyler hero bible with promptoverse art" → "more
specific mechanic direction to follow for now build what is obvious" → "the framework should
deeply embed parena and the ideas from the redgarden map editor" → "mod api first parena mod dev"
→ "do the whole game in pure parena as much as you can" → "actually lets do a hard fork from
redgarden repo wise" → "ECOWAR repo" → "either its there or use your token to create it" → "finish
what ur working on then iterate."

**A real, honest pivot from the 2026-08-20 scoping below, not silently overwritten**: the original
plan named `GoblinFoxDragon/apps2/battlegrounds_gui` as the interface fork source, with REDGARDEN's
newer features (bot AI, items, WASD movement) ported on top. This session's real-time direction
explicitly redirected the fork base to REDGARDEN itself instead — "hard fork from redgarden repo
wise" — which also happens to match `REDGARDEN/NORTHSTAR.md` §29's own separate, earlier
architecture recommendation ("a directly-piloted hero point at `packages/simulation/arena_game.c`/
`apps/arena` ... as ECOWAR's base simulation loop, extended with card-driven RTS systems grafted
on — not a fresh third `ServerState`"). The GFD-battlegrounds_gui plan is superseded, not forgotten
— see "Origin" below for the full original reasoning, still real history.

**Status**: hard-forked from REDGARDEN at commit `1515caf` (full REDGARDEN git history now part of
this repo — 446+ commits), build verified (`bash scripts/build.sh` + `bazel build //...`) and
tests verified (`bash scripts/test_arena.sh` + `bazel test //tests/...`, same real-world result
REDGARDEN itself gets: every check passes except the already-documented, sandbox-only
`test_arena_replay` segfault). A dedicated 1v1 matchmaker + bot pool (`ops/systemd/ecowar-
matchmaker.service` / `ecowar-bot-pool.service`, port `:9779`, distinct from REDGARDEN's own
`777x`/`877x` range) is now actually deployed and live (2026-09-11) — see the incident note below,
not just staged.

**Status update, 2026-09-11: the "does ECOWAR report under its own agent identity or REDGARDEN's"
question above (Direction for what comes next) is resolved: its own.** Real incident, found and
fixed: `ecowar-matchmaker.service` had been dead for 5 days (`EnvironmentFile` referenced a
credentials file that never existed for ECOWAR specifically, and a missing *required*
`EnvironmentFile` fails a systemd unit's entire activation, not just the feature it backs) while
the bot pool kept running against a matchmaker nothing was listening on — every real player's
`PLAY.bat` was stuck on "queueing" with nothing to answer it. Fixed by provisioning a real,
distinct `ECOWAR-BOTS` M2M agent in IDUNA (`IDUNA/config/agents.json` +
`202609110001_ecowar_bots_agent.sql`), writing its real secret to `var/ecowar-iduna-agent.env`,
and making the `EnvironmentFile` line optional going forward so this exact failure mode can't
recur. Live-verified: a real two-bot test match queued, matched, spawned a server, connected both
bots, and exchanged real gameplay ticks. See `CHANGELOG.md` for the full writeup. Real, separate,
not-yet-fixed gap found along the way (needs root): `var/matches`/`var/corpus` are owned by a
different user without world-write permission, so match/AI-corpus logging silently fails.

**Real card system shipped** (`packages/simulation/arena_game.c`'s own `ECOWAR_CARDS` catalog +
`ecowar_resolve_card_effect`): 16 cards, each grounded in a real `TYLER/multiverse_heroes.md`
entry, mapped to 5 already-proven engine mechanics (damage/heal/slow/silence/Flow). The actual
magnitude for each card is computed by a real PARENA mod (`PARENA/stdlib/ecowar/
card_effect_mod.prn`, ECOWAR's own new mod namespace) doing genuine I32 decision logic — a real
branch over all 16 card ids, not just a bare trigger like every REDGARDEN mod before it — per the
founder's own "do the whole game in pure parena as much as you can." 14 tests
(`tests/test_ecowar_cards.c`), all passing.

**First BIG_O bridge (EMPIRE NORTHSTAR §3.1, kanban #576):** each player carries a BIG_O
attention/decorum meter. The caster's BIG_O decorum band (`packages/simulation/bigo_witness_rules.c`,
vendored from `BIG_O/core/witness_rules.c`, generated from `PARENA/stdlib/big_o/witness_rules.prn`)
gates casting: CANCELLED (BIG_O's fail state) can't play a card, every other band casts normally. A
successful cast writes decorum back through BIG_O's own `decorum_after()`. The MYTHIC/MUNDANE action
mapping (MYTHIC = -25, MUNDANE = +1) is an invented v1 tuning, flagged for founder sign-off. Decorum
is not on the wire snapshot and no HUD shows it yet, so it is a host-side mechanic only for now.

**Card input is wired:** V/G keybinds send `PACKET_ARENA_CARD_PLAY` into `arena_ecowar_play_card`,
with a shared cooldown. No deck/hand UI exists yet (EMPIRE NORTHSTAR §3.3, separate later work).

**Card art: queued, not yet generated.** All 16 real Prompt-o-verse generation requests (one per
card, matching its real source hero) are queued in the shared, durable `emily promptoverse` queue
— but draining them (`emily promptoverse work`) needs real `gcloud`/Vertex AI credentials this
session's own user (`treeiii`) doesn't have (`gcloud auth list` → "No credentialed accounts"),
unlike `fatbaby`'s own sessions. A real, honest environmental gap, not a code bug — whoever runs
`emily promptoverse work` next with working credentials drains these 16 already-queued requests.

Gameplay otherwise remains identical to REDGARDEN's `apps/arena`/`apps/arena_server` for now —
the fork gives ECOWAR its own repo, history, and deploy identity, plus its first real gameplay
mechanic (cards); deeper RTS/deck-building systems are genuinely not started yet, per the same
"build what is obvious" sequencing.

### Direction for what comes next (real, not yet built)

- **Separate deployment**: ECOWAR's own matchmaker + bot-pool (1v1, own port range, own systemd
  units) — distinct from REDGARDEN's `:7778-7780`/`:8778` range so the two can run on the same box
  without collision.
- **PARENA-embedded, mod-API-first**: "the framework should deeply embed parena... mod api first
  parena mod dev... do the whole game in pure parena as much as you can." Every REDGARDEN mod to
  date (Bloodflower, Tree passive, Duck's Smoke Bomb, Abraham's Fireball, build templates, item
  curriculum) uses the same real, deliberate shape — "the mod is the trigger, host C does the real
  work" — because VS0 (PARENA's current compiler) has real, current gaps: no `F32` mod parameters,
  no `Vec`/array parameters, no closures (see `PARENA/STDLIB.md` and `ladybug`'s own README for the
  full list). ECOWAR should push past that trigger-only pattern wherever VS0 genuinely allows real
  logic in PARENA (I32-only arithmetic, `match`/`cond` decision logic — e.g. a card's own effect
  resolution) rather than defaulting to "just a trigger" out of habit, while staying honest about
  what VS0 still can't do yet (anything needing floats or arrays stays in C, flagged, not forced).
- **Map editor ideas**: "the ideas from the redgarden map editor" — no such editor exists yet
  anywhere in this monorepo (confirmed via a real search before writing this) — read as forward
  guidance for how ECOWAR's own future map/level tooling should be designed, not a reference to an
  existing tool to port.
- **16 cards from TYLER's hero bible + Prompt-o-verse art**: real card content, not yet built —
  `TYLER/multiverse_heroes.md` is the source roster, `emily promptoverse` is the real art pipeline
  already established for exactly this kind of asset (see BRAWLPIT's own fighter roster for the
  precedent: lore into TYLER's hero bible first, then real stats/mechanics).

## Origin — ECOWAR's earlier scoping (2026-08-20, superseded above, kept for real history)

Founder, real-time (2026-08-20): "build ECOWAR" → "separate lobby" → "separate source" → "HARD
FORK" → "in order to maintain easy hackability" → "we want to hard fork the GFD version interface
wise and we want the features of the new mainline REDGARDEN like improved ai and items and wasd
movement etc."

Concretely: a genuinely separate, independently-forked codebase (not just a separate mode/
matchmaker/client living inside one shared REDGARDEN repo — an earlier, since-superseded scoping
pass) — forking `GoblinFoxDragon/apps2/battlegrounds_gui`'s interface, but pulling in mainline
REDGARDEN's newer improvements (bot AI, item catalog, WASD movement) on top of it. The rationale
was explicit: keep both REDGARDEN and this fork simple and hackable, rather than one shared
codebase accumulating both games' complexity — a rationale that still holds even though the fork
base itself changed.

Before the hard-fork direction, ECOWAR was scoped as a new REDGARDEN game mode (`REDGARDEN/
NORTHSTAR.md` §29, added 2026-08-13) reviving REDGARDEN's original deck-building/card-RTS vertical
slice (`packages/simulation/local_game.c`) blended with arena-side MOBA elements. See
`REDGARDEN/NORTHSTAR.md` §29 (still present in this repo's own history/tree, forked in) for that
scoping's full writeup.

## Real, unresolved design questions (not decided by this doc)

- Full hero kits vs. a simpler card-summoned unit tier for the RTS-troop half of the original
  card-game design (§29's own open question 2, never resolved).
- The dragon/shared-structures objective (§29's own open question 3, never resolved).
- Exact card mechanics — "more specific mechanic direction to follow" per the founder's own
  words this session; the 16-card catalog below is content, not yet a resolved mechanics system.
- Sync model with REDGARDEN going forward: one-time fork plus manual re-porting of individual
  fixes (shankpit-460's own established precedent), or something else — not decided here.

None of this is decided. Flagged honestly as open, not silently resolved.

## Related

- `REDGARDEN` — the fork source (full history preserved in this repo).
- `GoblinFoxDragon/apps2/battlegrounds_gui` — the original (superseded) interface fork source.
- `TYLER/multiverse_heroes.md` — the hero-bible source for this repo's own card content.
- `PARENA` — the language this framework should deeply embed, mod-API-first.
- `EMILY/BACKLOG.md` SECTION 188 (S188-04, 2026-08-20 scoping) and SECTION 202 (2026-08-27,
  this fork) — the real-time scoping threads in full.
