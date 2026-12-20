// rules_test.mjs -- checks web/rules.wasm (PARENA stdlib/ecowar/rts_rules.prn) gives the game's real numbers.
import { readFileSync } from "node:fs";
const { instance } = await WebAssembly.instantiate(readFileSync(new URL("./rules.wasm", import.meta.url)));
const R = instance.exports;
let fails = 0;
const eq = (name, got, want) => { if (got !== want) { fails++; console.log(`FAIL ${name}: got ${got}, want ${want}`); } };
eq("factory hp", R.kind_hp(3), 1500); eq("grove hp", R.kind_hp(11), 1500);
eq("factions", [0, 7, 8, 15, 20].map(R.kind_faction).join(), "0,0,1,1,2");
eq("tesla shreds bees", R.hit_damage(6, 8), 45);       // 26 * 175%
eq("mortar can't track bees", R.hit_damage(5, 9), 13); // 45 * 30%
eq("mortar vs building", R.hit_damage(5, 4), 72);      // 45 * 160%
eq("acid eats metal", R.hit_damage(12, 2), 27);        // 18 * 150%
eq("harvester can't attack", R.hit_damage(0, 1), 1);
eq("industry mines ore, not acid", [R.can_harvest(0, 20), R.can_harvest(0, 22), R.can_harvest(8, 22)].join(), "1,0,1");
eq("trains", [R.trains_at(3, 2), R.trains_at(3, 9), R.trains_at(11, 10)].join(), "1,0,1");
eq("building stages", [R.building_stage(10, 100, 1), R.building_stage(60, 100, 1), R.building_stage(100, 90, 1), R.building_stage(100, 20, 1), R.building_stage(100, 0, 0)].join(), "0,1,2,3,4");
eq("field stages", [R.field_stage(600, 600), R.field_stage(300, 600), R.field_stage(100, 600), R.field_stage(0, 600)].join(), "0,1,2,-1");
eq("fx frames", [R.fx_frame(0, 5), R.fx_frame(9, 5), R.fx_frame(20, 5)].join(), "0,2,-1");
eq("forest builds workers first", R.forest_next_build(250, 0, 0, 0, 0, 0, 0), 8);
eq("then an acid tree", R.forest_next_build(250, 3, 0, 0, 0, 0, 0), 12);
eq("saves when poor", R.forest_next_build(10, 6, 9, 0, 9, 1, 0), -1);
eq("attack timing", [R.forest_attack_now(9, 2000, 0), R.forest_attack_now(3, 3600, 0), R.forest_attack_now(6, 3600, 0), R.forest_attack_now(6, 3600, 3000)].join(), "0,0,1,0");
eq("winner", [R.winner(10, 10), R.winner(10, 0), R.winner(0, 10)].join(), "0,1,2");
eq("iso", [R.iso_x(300, 100, 64), R.iso_y(300, 100, 32)].join(), "128,128");
eq("place", [R.place_ok(300, 200, 1), R.place_ok(900, 200, 1), R.place_ok(300, 50, 1), R.place_ok(300, 200, 0)].join(), "1,0,0,0");
eq("no divide-by-zero trap", R.target_score(100, 10, 0, 1) !== undefined, true);
console.log(fails ? `${fails} failed` : "rules_test: all passed");
process.exit(fails ? 1 : 0);
